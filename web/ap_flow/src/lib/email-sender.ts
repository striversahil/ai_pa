import { getCloudflareContext } from "@opennextjs/cloudflare";
import { after } from "next/server";
import { execute, q } from "./db";
import { addEmailSuppression, getEmailSuppression } from "./email-audience";
import { getEmailSentToday, recordEmailEvent, refreshEmailCampaignCounts } from "./email-campaigns";
import { getEmailConfig, isEmailSenderConfigured } from "./email-settings";
import { withJobLock } from "./job-locks";
import { envValue } from "./env";
import { recordEmailCampaignAttribution } from "./attribution";
import {
  buildEmailContent,
  buildUnsubscribeHeaders,
  buildUnsubscribeUrl,
  classifySendError,
  computeWarmup,
  normalizeEmail,
} from "./email-utils";
import type { EmailCampaignRecord, EmailConfig } from "./email-types";

interface EmailBindingMessage {
  from: string | { email: string; name: string };
  to: string | { email: string; name: string };
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

interface EmailBinding {
  send(message: EmailBindingMessage): Promise<{ messageId?: string } | void>;
}

interface RunnerRecipient {
  id: string;
  campaign_id: string;
  email: string;
  name: string | null;
  unsubscribe_token: string;
  attempts: number;
  lead_id?: string | null;
  contact_id?: string | null;
}

export interface EmailSliceResult {
  processed: number;
  sent: number;
  skipped: number;
  failed: number;
  campaigns: string[];
  error?: string;
}

function getEmailBinding(): EmailBinding | null {
  try {
    const env = getCloudflareContext().env as { EMAIL?: EmailBinding };
    return env.EMAIL ?? null;
  } catch {
    return null;
  }
}

export function emailPublicOrigin(): string {
  return (envValue("APP_URL") || "https://ap-flow.connect-bui2.workers.dev").replace(/\/+$/, "");
}

function bindingError(): Error & { code: string } {
  const error = new Error("Email sending binding EMAIL is not configured on this Worker.") as Error & { code: string };
  error.code = "E_BINDING_MISSING";
  return error;
}

export async function setRecipient(
  id: string,
  status: string,
  fields: { messageId?: string | null; errorCode?: string | null; errorMessage?: string | null; sent?: boolean; delivered?: boolean } = {}
): Promise<void> {
  const sentAt = fields.sent ? new Date().toISOString() : null;
  const deliveredAt = fields.delivered ? new Date().toISOString() : null;
  await execute(
    `UPDATE email_recipients
        SET status = $2,
            message_id = COALESCE($3, message_id),
            error_code = $4,
            error_message = $5,
            sent_at = CASE WHEN $6 IS NOT NULL THEN $6 ELSE sent_at END,
            delivered_at = CASE WHEN $7 IS NOT NULL THEN $7 ELSE delivered_at END,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [
      id,
      status,
      fields.messageId ?? null,
      fields.errorCode ?? null,
      fields.errorMessage ?? null,
      sentAt,
      deliveredAt,
    ]
  );
}

function buildFrom(config: EmailConfig, campaign: EmailCampaignRecord): string | { email: string; name: string } {
  const email = campaign.from_email || config.fromEmail;
  const name = (campaign.from_name || config.fromName || "").trim();
  return name ? { email, name } : email;
}

function recipientAddress(recipient: RunnerRecipient): string | { email: string; name: string } {
  const name = (recipient.name || "").trim();
  return name ? { email: recipient.email, name } : recipient.email;
}

/** Recover recipient rows a killed isolate left in SENDING. */
async function reclaimStaleSends(): Promise<void> {
  await execute(
    `UPDATE email_recipients
        SET status = CASE WHEN attempts >= 5 THEN 'FAILED' ELSE 'PENDING' END,
            error_message = CASE WHEN attempts >= 5 THEN COALESCE(error_message, 'Send was interrupted before the provider accepted it') ELSE error_message END,
            updated_at = CURRENT_TIMESTAMP
      WHERE status = 'SENDING'
        AND datetime(updated_at) < datetime('now','-2 minutes')`
  );
}

export async function runEmailSlice(now: Date = new Date()): Promise<EmailSliceResult> {
  const result: EmailSliceResult = { processed: 0, sent: 0, skipped: 0, failed: 0, campaigns: [] };
  const config = await getEmailConfig();
  if (!isEmailSenderConfigured(config)) {
    return { ...result, error: "Set a from email and sending domain in Settings first." };
  }
  const binding = getEmailBinding();
  if (!binding) return { ...result, error: "Email binding EMAIL is not configured on this Worker." };
  await reclaimStaleSends();

  const sentToday = await getEmailSentToday(now);
  const warmup = computeWarmup(config, sentToday, now);
  let budget = Math.min(warmup.minuteLimit, warmup.remainingToday);
  if (budget <= 0) return result;
  let stop = false;

  const active = await q<EmailCampaignRecord>(
    "SELECT * FROM email_campaigns WHERE status IN ('QUEUED','RUNNING') ORDER BY COALESCE(started_at, created_at) ASC LIMIT 10"
  );
  const origin = emailPublicOrigin();

  for (const campaign of active.rows) {
    if (stop || budget <= 0) break;
    result.campaigns.push(campaign.id);
    if (campaign.status === "QUEUED") {
      await execute("UPDATE email_campaigns SET status = 'RUNNING', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [campaign.id]);
    }
    const pending = await q<RunnerRecipient>(
      "SELECT id, campaign_id, email, name, unsubscribe_token, attempts, lead_id, contact_id FROM email_recipients WHERE campaign_id = $1 AND status = 'PENDING' ORDER BY created_at ASC LIMIT $2",
      [campaign.id, Math.max(1, Math.min(200, budget * 3))]
    );
    for (const recipient of pending.rows) {
      if (stop || budget <= 0) break;
      const suppression = await getEmailSuppression(recipient.email);
      if (suppression) {
        await setRecipient(recipient.id, "SKIPPED", { errorCode: "SUPPRESSED", errorMessage: suppression.reason || "suppressed" });
        await recordEmailEvent({
          campaignId: campaign.id,
          recipientId: recipient.id,
          email: recipient.email,
          type: "SKIPPED",
          detail: "Suppressed: " + (suppression.reason || "suppressed"),
        });
        result.skipped += 1;
        continue;
      }
      const attempts = Number(recipient.attempts || 0) + 1;
      await execute(
        "UPDATE email_recipients SET status = 'SENDING', attempts = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
        [recipient.id, attempts]
      );
      result.processed += 1;
      try {
        const unsubscribeUrl = buildUnsubscribeUrl(origin, recipient.unsubscribe_token);
        const content = buildEmailContent({
          htmlBody: campaign.html_body,
          textBody: campaign.text_body,
          preheader: campaign.preheader,
          unsubscribeUrl,
          footerAddress: config.footerAddress,
        });
        const response = await binding.send({
          from: buildFrom(config, campaign),
          to: recipientAddress(recipient),
          subject: campaign.subject,
          html: content.html,
          text: content.text,
          replyTo: campaign.reply_to || config.replyTo || undefined,
          headers: {
            ...buildUnsubscribeHeaders(unsubscribeUrl),
            "X-Apflow-Campaign": campaign.id,
          },
        });
        const messageId = response && "messageId" in response ? response.messageId || null : null;
        await setRecipient(recipient.id, "SENT", { messageId, sent: true });
        if (recipient.lead_id) {
          await recordEmailCampaignAttribution({
            leadId: recipient.lead_id,
            contactId: recipient.contact_id || null,
            campaignId: campaign.id,
            campaignName: campaign.name,
            subject: campaign.subject,
            sentAt: new Date().toISOString(),
            messageId,
          });
        }
        await recordEmailEvent({
          campaignId: campaign.id,
          recipientId: recipient.id,
          email: recipient.email,
          type: "SENT",
          detail: messageId ? "Message " + messageId : "Accepted by provider",
          payload: { messageId, attempts },
        });
        result.sent += 1;
        budget -= 1;
      } catch (error) {
        const classified = classifySendError(error);
        if (classified.kind === "retry") {
          if (attempts >= 5) {
            await setRecipient(recipient.id, "FAILED", { errorCode: classified.code, errorMessage: classified.message });
            result.failed += 1;
          } else {
            await setRecipient(recipient.id, "PENDING", { errorCode: classified.code, errorMessage: classified.message });
          }
          await recordEmailEvent({
            campaignId: campaign.id,
            recipientId: recipient.id,
            email: recipient.email,
            type: "RETRY",
            detail: classified.code + ": " + classified.message,
          });
          result.error = classified.message;
          stop = true;
          break;
        }
        if (classified.kind === "config") {
          await setRecipient(recipient.id, "FAILED", { errorCode: classified.code, errorMessage: classified.message });
          await execute(
            "UPDATE email_campaigns SET status = 'FAILED', error = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
            [campaign.id, classified.message]
          );
          await recordEmailEvent({
            campaignId: campaign.id,
            recipientId: recipient.id,
            email: recipient.email,
            type: "CAMPAIGN_FAILED",
            detail: classified.code + ": " + classified.message,
          });
          result.failed += 1;
          result.error = classified.message;
          stop = true;
          break;
        }
        const bounced = classified.code === "E_DELIVERY_FAILED";
        await setRecipient(recipient.id, bounced ? "BOUNCED" : "FAILED", {
          errorCode: classified.code,
          errorMessage: classified.message,
        });
        if (classified.suppress) {
          await addEmailSuppression(
            recipient.email,
            bounced ? "hard_bounce" : "provider_suppressed",
            "provider",
            { code: classified.code, campaignId: campaign.id }
          );
        }
        await recordEmailEvent({
          campaignId: campaign.id,
          recipientId: recipient.id,
          email: recipient.email,
          type: bounced ? "BOUNCE" : "FAILED",
          detail: classified.code + ": " + classified.message,
        });
        result.failed += 1;
      }
    }
    await refreshEmailCampaignCounts(campaign.id);
  }
  return result;
}

export async function runEmailScheduled(): Promise<EmailSliceResult | null> {
  return withJobLock("email:send", 80, () => runEmailSlice());
}

export function triggerEmailProcessing(): void {
  const work = async (): Promise<void> => {
    try {
      await runEmailScheduled();
    } catch (error) {
      console.error("[email] immediate slice failed", error);
    }
  };
  try {
    after(work);
  } catch {
    void work();
  }
}

export async function sendTestEmail(to: string, subject = "ap_flow email test"): Promise<{ messageId: string | null }> {
  const email = normalizeEmail(to);
  if (email !== to.trim().toLowerCase() || !email.includes("@")) throw new Error("Enter a valid destination email.");
  const config = await getEmailConfig();
  if (!isEmailSenderConfigured(config)) throw new Error("Set your from email and sending domain in Settings first.");
  const binding = getEmailBinding();
  if (!binding) throw new Error("Email sending binding EMAIL is not configured on this Worker.");
  const unsubscribeUrl = buildUnsubscribeUrl(emailPublicOrigin(), "test-token");
  const content = buildEmailContent({
    htmlBody: "<p>Your ap_flow email sender is configured correctly.</p>",
    textBody: "Your ap_flow email sender is configured correctly.",
    preheader: "Test email from ap_flow",
    unsubscribeUrl,
    footerAddress: config.footerAddress,
  });
  const fromName = config.fromName.trim();
  const response = await binding.send({
    from: fromName ? { email: config.fromEmail, name: fromName } : config.fromEmail,
    to: email,
    subject,
    html: content.html,
    text: content.text,
    replyTo: config.replyTo || undefined,
    headers: buildUnsubscribeHeaders(unsubscribeUrl),
  });
  return { messageId: response && "messageId" in response ? response.messageId || null : null };
}
