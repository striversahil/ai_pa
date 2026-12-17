import { addEmailSuppression } from "./email-audience";
import { recordEmailEvent, refreshEmailCampaignCounts } from "./email-campaigns";
import { one } from "./db";
import { setRecipient } from "./email-sender";
import type { NormalizedEmailEvent } from "./email-types";

interface WebhookRecipientRow {
  id: string;
  campaign_id: string;
  email: string;
  status: string;
}

async function findWebhookRecipient(event: NormalizedEmailEvent): Promise<WebhookRecipientRow | null> {
  if (event.recipientId) {
    return one<WebhookRecipientRow>(
      "SELECT id, campaign_id, email, status FROM email_recipients WHERE id = $1",
      [event.recipientId]
    );
  }
  if (event.campaignId) {
    return one<WebhookRecipientRow>(
      "SELECT id, campaign_id, email, status FROM email_recipients WHERE campaign_id = $1 AND email = $2",
      [event.campaignId, event.email]
    );
  }
  return one<WebhookRecipientRow>(
    "SELECT id, campaign_id, email, status FROM email_recipients WHERE email = $1 ORDER BY created_at DESC LIMIT 1",
    [event.email]
  );
}

export async function processEmailWebhook(
  events: NormalizedEmailEvent[]
): Promise<{ processed: number; suppressed: number }> {
  let processed = 0;
  let suppressed = 0;
  const touched = new Set<string>();
  for (const event of events) {
    const recipient = await findWebhookRecipient(event);
    const campaignId = event.campaignId || recipient?.campaign_id || null;
    if (campaignId) touched.add(campaignId);
    if (event.type === "DELIVERED") {
      if (recipient && ["PENDING", "SENDING", "SENT"].includes(recipient.status)) {
        await setRecipient(recipient.id, "DELIVERED", { delivered: true });
      }
      await recordEmailEvent({
        campaignId,
        recipientId: recipient?.id || null,
        email: event.email,
        type: "DELIVERED",
        detail: "Delivery confirmed by webhook",
        payload: { messageId: event.messageId },
      });
      processed += 1;
      continue;
    }
    const reason =
      event.type === "BOUNCE" ? event.reason || "hard_bounce" : event.type === "COMPLAINT" ? event.reason || "complaint" : "unsubscribe";
    await addEmailSuppression(event.email, reason, "webhook", {
      type: event.type,
      campaignId,
      messageId: event.messageId,
    });
    suppressed += 1;
    if (recipient) {
      if (event.type === "BOUNCE") {
        await setRecipient(recipient.id, "BOUNCED", { errorCode: "BOUNCE", errorMessage: reason });
      } else if (event.type === "COMPLAINT") {
        await setRecipient(recipient.id, "COMPLAINED", { errorCode: "COMPLAINT", errorMessage: reason });
      } else if (["PENDING", "SENDING", "FAILED", "SKIPPED"].includes(recipient.status)) {
        await setRecipient(recipient.id, "UNSUBSCRIBED", { errorCode: "UNSUBSCRIBED", errorMessage: reason });
      }
    }
    await recordEmailEvent({
      campaignId,
      recipientId: recipient?.id || null,
      email: event.email,
      type: event.type,
      detail: reason,
      payload: { messageId: event.messageId },
    });
    processed += 1;
  }
  for (const campaignId of touched) await refreshEmailCampaignCounts(campaignId);
  return { processed, suppressed };
}

export async function unsubscribeByToken(
  token: string,
  source = "link"
): Promise<{ email: string; campaignId: string } | null> {
  const clean = String(token || "").trim();
  if (!clean || clean.length > 200) return null;
  const recipient = await one<WebhookRecipientRow & { unsubscribe_token: string }>(
    "SELECT id, campaign_id, email, status FROM email_recipients WHERE unsubscribe_token = $1",
    [clean]
  );
  if (!recipient) return null;
  await addEmailSuppression(recipient.email, "unsubscribe", source, {
    campaignId: recipient.campaign_id,
    recipientId: recipient.id,
  });
  if (["PENDING", "SENDING", "FAILED"].includes(recipient.status)) {
    await setRecipient(recipient.id, "UNSUBSCRIBED", { errorCode: "UNSUBSCRIBED", errorMessage: "Unsubscribed via link" });
  }
  await recordEmailEvent({
    campaignId: recipient.campaign_id,
    recipientId: recipient.id,
    email: recipient.email,
    type: "UNSUBSCRIBE",
    detail: "Unsubscribed via " + source,
  });
  await refreshEmailCampaignCounts(recipient.campaign_id);
  return { email: recipient.email, campaignId: recipient.campaign_id };
}
