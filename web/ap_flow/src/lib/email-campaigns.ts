import { randomBytes, randomUUID } from "node:crypto";
import { execute, getD1, initDb, one, q } from "./db";
import { getEmailConfig, isEmailSenderConfigured } from "./email-settings";
import { getEmailSuppression, listEmailAudience } from "./email-audience";
import { isValidEmail, lintEmail, normalizeEmail } from "./email-utils";
import { emitWebhookEvent } from "./webhook-events";
import type {
  EmailCampaignRecord,
  EmailEventRecord,
  EmailRecipientRecord,
  EmailSendStats,
} from "./email-types";

export interface CreateEmailCampaignInput {
  name: string;
  subject: string;
  preheader?: string | null;
  fromName?: string | null;
  fromEmail?: string | null;
  replyTo?: string | null;
  htmlBody?: string;
  textBody?: string;
}

export type EmailCampaignAction = "start" | "pause" | "resume" | "cancel";

function nowIso(): string {
  return new Date().toISOString();
}

function newToken(): string {
  return randomBytes(24).toString("hex");
}

export async function getEmailCampaign(id: string): Promise<EmailCampaignRecord | null> {
  const row = await one<EmailCampaignRecord>("SELECT * FROM email_campaigns WHERE id = $1", [id]);
  return row ? { ...row, linter: Array.isArray(row.linter) ? row.linter : [] } : null;
}

export async function listEmailCampaigns(limit = 100): Promise<EmailCampaignRecord[]> {
  const rows = await q<EmailCampaignRecord>(
    "SELECT * FROM email_campaigns ORDER BY created_at DESC LIMIT $1",
    [Math.max(1, Math.min(200, limit))]
  );
  return rows.rows.map((row) => ({ ...row, linter: Array.isArray(row.linter) ? row.linter : [] }));
}

export async function listEmailRecipients(campaignId: string, limit = 100): Promise<EmailRecipientRecord[]> {
  const rows = await q<EmailRecipientRecord>(
    "SELECT id, campaign_id, email, name, contact_id, lead_id, status, attempts, message_id, error_code, error_message, sent_at, delivered_at, created_at, updated_at FROM email_recipients WHERE campaign_id = $1 ORDER BY created_at ASC LIMIT $2",
    [campaignId, Math.max(1, Math.min(200, limit))]
  );
  return rows.rows;
}

export async function listEmailEvents(limit = 50): Promise<EmailEventRecord[]> {
  const rows = await q<EmailEventRecord>(
    "SELECT * FROM email_events ORDER BY created_at DESC LIMIT $1",
    [Math.max(1, Math.min(200, limit))]
  );
  return rows.rows;
}

export async function recordEmailEvent(input: {
  campaignId?: string | null;
  recipientId?: string | null;
  email?: string | null;
  type: string;
  detail?: string | null;
  payload?: Record<string, unknown>;
}): Promise<void> {
  await execute(
    `INSERT INTO email_events (id, campaign_id, recipient_id, email, type, detail, payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [
      randomUUID(),
      input.campaignId || null,
      input.recipientId || null,
      input.email ? normalizeEmail(input.email) : null,
      input.type,
      input.detail || null,
      input.payload || {},
    ]
  );
  await emitWebhookEvent("email.event", {
    campaign_id: input.campaignId || null,
    recipient_id: input.recipientId || null,
    email: input.email || null,
    type: input.type,
    detail: input.detail || null,
    payload: input.payload || {},
  });
}

async function emitEmailCampaignStatus(campaign: EmailCampaignRecord): Promise<void> {
  await emitWebhookEvent("email.campaign_status_changed", {
    campaign_id: campaign.id,
    name: campaign.name,
    status: campaign.status,
    total_count: campaign.total_count,
    sent_count: campaign.sent_count,
    failed_count: campaign.failed_count,
  });
}

export async function createEmailCampaign(input: CreateEmailCampaignInput): Promise<EmailCampaignRecord> {
  const name = String(input.name || "").trim().slice(0, 120);
  const subject = String(input.subject || "").trim().slice(0, 300);
  const htmlBody = String(input.htmlBody || "");
  const textBody = String(input.textBody || "");
  if (!name) throw new Error("Campaign name is required.");
  if (!subject) throw new Error("Subject line is required.");
  if (!htmlBody.trim() && !textBody.trim()) throw new Error("Write an HTML or plain-text email body.");
  if (htmlBody.length > 500000 || textBody.length > 500000) throw new Error("Email body is too large (500 KB max).");
  const fromEmail = normalizeEmail(input.fromEmail || "");
  if (fromEmail && !isValidEmail(fromEmail)) throw new Error("From email is not valid.");
  const replyTo = normalizeEmail(input.replyTo || "");
  if (replyTo && !isValidEmail(replyTo)) throw new Error("Reply-to email is not valid.");
  const preheader = String(input.preheader || "").trim().slice(0, 240) || null;
  const fromName = String(input.fromName || "").trim().slice(0, 120) || null;
  const linter = lintEmail({ subject, preheader, htmlBody, textBody });
  const id = randomUUID();
  await execute(
    `INSERT INTO email_campaigns (id, name, subject, preheader, from_name, from_email, reply_to, html_body, text_body, status, linter)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'DRAFT',$10)`,
    [id, name, subject, preheader, fromName, fromEmail || null, replyTo || null, htmlBody, textBody, linter]
  );
  const campaign = await getEmailCampaign(id);
  if (!campaign) throw new Error("Could not create email campaign.");
  return campaign;
}

// Explicit workflow targets must never enter the ordinary all-audience DRAFT path.
export async function queueTargetedEmail(input: CreateEmailCampaignInput, target: string) {
  const email = normalizeEmail(target);
  const subject = String(input.subject || '').trim();
  const text = String(input.textBody || '').trim();
  if (!isValidEmail(email) || !subject || /[\r\n]/.test(subject) || subject.length > 300 || !text || text.length > 20000) {
    throw new Error('A single valid recipient, subject and message are required.');
  }
  if (!isEmailSenderConfigured(await getEmailConfig())) throw new Error('Configure email sending first.');
  if (await getEmailSuppression(email)) throw new Error('Recipient suppressed.');
  const id = randomUUID();
  const db = getD1();
  await db.batch([
    db.prepare(`INSERT INTO email_campaigns (id,name,subject,text_body,html_body,status,total_count,started_at,linter)
      VALUES (?,?,?,?,'','QUEUED',1,?,?)`).bind(id,String(input.name || 'CRM workflow').slice(0,120),subject,text,nowIso(),
      JSON.stringify(lintEmail({subject,preheader:null,textBody:text,htmlBody:''}))),
    db.prepare(`INSERT INTO email_recipients (id,campaign_id,email,unsubscribe_token,status) VALUES (?,?,?,?,'PENDING')`)
      .bind(randomUUID(),id,email,newToken()),
  ]);
  return { id, status: 'QUEUED' };
}

export async function startEmailCampaign(id: string): Promise<EmailCampaignRecord> {
  const campaign = await getEmailCampaign(id);
  if (!campaign) throw new Error("Email campaign not found.");
  if (campaign.status !== "DRAFT") throw new Error("Only draft campaigns can be started.");
  const config = await getEmailConfig();
  if (!isEmailSenderConfigured(config)) {
    throw new Error("Set your from email and sending domain in Settings before starting a campaign.");
  }
  const audience = await listEmailAudience();
  if (audience.contacts.length === 0) throw new Error("No email contacts in the audience yet.");
  const tokenById = new Map(audience.contacts.map((contact) => [contact.email, newToken()]));
  await initDb();
  const db = getD1();
  const statements = audience.contacts.map((contact) => {
    const suppressed = contact.suppressed;
    return db
      .prepare(
        `INSERT OR IGNORE INTO email_recipients
           (id, campaign_id, email, name, contact_id, lead_id, unsubscribe_token, status, error_code, error_message)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      )
      .bind(
        randomUUID(),
        campaign.id,
        contact.email,
        contact.name || null,
        contact.contact_id || null,
        contact.lead_id || null,
        tokenById.get(contact.email) || newToken(),
        suppressed ? "SKIPPED" : "PENDING",
        suppressed ? "SUPPRESSED" : null,
        suppressed ? contact.suppression_reason || "suppressed" : null
      );
  });
  for (let index = 0; index < statements.length; index += 40) {
    await db.batch(statements.slice(index, index + 40));
  }
  const eligible = audience.contacts.filter((contact) => !contact.suppressed).length;
  const startedAt = nowIso();
  await execute(
    `UPDATE email_campaigns
        SET status = $2, total_count = $3, started_at = $4, completed_at = CASE WHEN $5 = 0 THEN $4 ELSE NULL END, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [campaign.id, eligible > 0 ? "QUEUED" : "COMPLETED", audience.contacts.length, startedAt, eligible]
  );
  await recordEmailEvent({
    campaignId: campaign.id,
    type: "CAMPAIGN_STARTED",
    detail: audience.contacts.length + " contacts queued, " + (audience.contacts.length - eligible) + " suppressed",
    payload: { total: audience.contacts.length, eligible, skipped: audience.contacts.length - eligible },
  });
  const started = (await refreshEmailCampaignCounts(campaign.id)) as EmailCampaignRecord;
  await emitEmailCampaignStatus(started);
  return started;
}

export async function refreshEmailCampaignCounts(campaignId: string): Promise<EmailCampaignRecord | null> {
  const c = "$1";
  await execute(
    `UPDATE email_campaigns
        SET total_count = (SELECT count(*) FROM email_recipients WHERE campaign_id = ${c}),
            sent_count = (SELECT count(*) FROM email_recipients WHERE campaign_id = ${c} AND status IN ('SENT','DELIVERED','BOUNCED','COMPLAINED')),
            delivered_count = (SELECT count(*) FROM email_recipients WHERE campaign_id = ${c} AND status = 'DELIVERED'),
            bounced_count = (SELECT count(*) FROM email_recipients WHERE campaign_id = ${c} AND status = 'BOUNCED'),
            complained_count = (SELECT count(*) FROM email_recipients WHERE campaign_id = ${c} AND status = 'COMPLAINED'),
            unsubscribed_count = (SELECT count(*) FROM email_recipients WHERE campaign_id = ${c} AND status = 'UNSUBSCRIBED'),
            failed_count = (SELECT count(*) FROM email_recipients WHERE campaign_id = ${c} AND status = 'FAILED'),
            skipped_count = (SELECT count(*) FROM email_recipients WHERE campaign_id = ${c} AND status = 'SKIPPED'),
            updated_at = CURRENT_TIMESTAMP
      WHERE id = ${c}`,
    [campaignId]
  );
  const pending = await one<{ count: number }>(
    "SELECT count(*) AS count FROM email_recipients WHERE campaign_id = $1 AND status IN ('PENDING','SENDING')",
    [campaignId]
  );
  if (Number(pending?.count || 0) === 0) {
    await execute(
      `UPDATE email_campaigns
          SET status = 'COMPLETED', completed_at = COALESCE(completed_at, $2), updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND status IN ('QUEUED','RUNNING')`,
      [campaignId, nowIso()]
    );
  }
  return getEmailCampaign(campaignId);
}

export async function cancelEmailCampaign(id: string): Promise<EmailCampaignRecord> {
  const campaign = await getEmailCampaign(id);
  if (!campaign) throw new Error("Email campaign not found.");
  if (!["DRAFT", "QUEUED", "RUNNING", "PAUSED"].includes(campaign.status)) {
    throw new Error("This campaign can no longer be cancelled.");
  }
  await execute(
    "UPDATE email_recipients SET status = 'SKIPPED', error_code = 'CANCELLED', error_message = 'Campaign cancelled', updated_at = CURRENT_TIMESTAMP WHERE campaign_id = $1 AND status IN ('PENDING','SENDING')",
    [id]
  );
  await execute(
    "UPDATE email_campaigns SET status = 'CANCELLED', completed_at = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [id, nowIso()]
  );
  await recordEmailEvent({ campaignId: id, type: "CAMPAIGN_CANCELLED", detail: "Campaign cancelled" });
  const cancelled = (await refreshEmailCampaignCounts(id)) as EmailCampaignRecord;
  await emitEmailCampaignStatus(cancelled);
  return cancelled;
}

export async function applyEmailCampaignAction(
  id: string,
  action: EmailCampaignAction
): Promise<EmailCampaignRecord> {
  if (action === "start") return startEmailCampaign(id);
  const campaign = await getEmailCampaign(id);
  if (!campaign) throw new Error("Email campaign not found.");
  if (action === "cancel") return cancelEmailCampaign(id);
  if (action === "pause") {
    if (!["QUEUED", "RUNNING"].includes(campaign.status)) throw new Error("Only active campaigns can be paused.");
    await execute(
      "UPDATE email_campaigns SET status = 'PAUSED', updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [id]
    );
    await recordEmailEvent({ campaignId: id, type: "CAMPAIGN_PAUSED", detail: "Campaign paused" });
    const paused = (await getEmailCampaign(id)) as EmailCampaignRecord;
    await emitEmailCampaignStatus(paused);
    return paused;
  }
  if (action === "resume") {
    if (campaign.status !== "PAUSED") throw new Error("Only paused campaigns can be resumed.");
    await execute(
      "UPDATE email_campaigns SET status = 'QUEUED', updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [id]
    );
    await recordEmailEvent({ campaignId: id, type: "CAMPAIGN_RESUMED", detail: "Campaign resumed" });
    const resumed = (await getEmailCampaign(id)) as EmailCampaignRecord;
    await emitEmailCampaignStatus(resumed);
    return resumed;
  }
  throw new Error("Unknown campaign action.");
}

export async function cloneEmailCampaignDraft(id: string, label?: string): Promise<EmailCampaignRecord> {
  const source = await getEmailCampaign(id);
  if (!source) throw new Error("Email campaign not found.");
  if (source.status !== "DRAFT") {
    throw new Error("Only draft email campaigns can be cloned for recurring starts.");
  }
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
  const suffix = label ? " · " + label : " · " + stamp;
  const name = (source.name + suffix).slice(0, 120);
  const newId = randomUUID();
  await execute(
    `INSERT INTO email_campaigns
       (id, name, subject, preheader, from_name, from_email, reply_to, html_body, text_body, status, linter)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'DRAFT',$10)`,
    [
      newId,
      name,
      source.subject,
      source.preheader,
      source.from_name,
      source.from_email,
      source.reply_to,
      source.html_body,
      source.text_body,
      JSON.stringify(source.linter || []),
    ]
  );
  const clone = await getEmailCampaign(newId);
  if (!clone) throw new Error("Could not clone email campaign.");
  return clone;
}

export async function deleteEmailCampaign(id: string): Promise<boolean> {
  const campaign = await getEmailCampaign(id);
  if (!campaign) return false;
  if (campaign.status !== "DRAFT") throw new Error("Only draft campaigns can be deleted.");
  return (await execute("DELETE FROM email_campaigns WHERE id = $1", [id])) > 0;
}

export async function getEmailSentToday(now: Date = new Date()): Promise<number> {
  const day = now.toISOString().slice(0, 10);
  const row = await one<{ count: number }>(
    "SELECT count(*) AS count FROM email_recipients WHERE sent_at IS NOT NULL AND substr(sent_at, 1, 10) = $1",
    [day]
  );
  return Number(row?.count || 0);
}

export async function getEmailSendStats(): Promise<EmailSendStats> {
  const campaigns = await q<{ status: string; count: number }>(
    "SELECT status, count(*) AS count FROM email_campaigns GROUP BY status"
  );
  const recipients = await q<{ status: string; count: number }>(
    "SELECT status, count(*) AS count FROM email_recipients GROUP BY status"
  );
  const stats: EmailSendStats = {
    campaigns: 0,
    active: 0,
    completed: 0,
    sent: 0,
    delivered: 0,
    bounced: 0,
    complained: 0,
    unsubscribed: 0,
    failed: 0,
    skipped: 0,
    pending: 0,
  };
  for (const row of campaigns.rows) {
    const count = Number(row.count) || 0;
    stats.campaigns += count;
    if (row.status === "QUEUED" || row.status === "RUNNING") stats.active += count;
    if (row.status === "COMPLETED") stats.completed += count;
  }
  for (const row of recipients.rows) {
    const count = Number(row.count) || 0;
    const status = row.status;
    if (status === "SENT" || status === "DELIVERED") {
      stats.sent += count;
      if (status === "DELIVERED") stats.delivered += count;
    } else if (status === "BOUNCED") {
      stats.sent += count;
      stats.bounced += count;
    } else if (status === "COMPLAINED") {
      stats.sent += count;
      stats.complained += count;
    } else if (status === "UNSUBSCRIBED") stats.unsubscribed += count;
    else if (status === "FAILED") stats.failed += count;
    else if (status === "SKIPPED") stats.skipped += count;
    else if (status === "PENDING" || status === "SENDING") stats.pending += count;
  }
  return stats;
}
