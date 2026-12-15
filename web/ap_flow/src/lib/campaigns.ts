import { randomUUID } from "node:crypto";
import { getD1, q, one } from "./db";
import { enqueueCampaign } from "./jobs";
import { estimateCost } from "./rates";
import type { CampaignRecord, CampaignRecipient, TemplateRecord } from "./types";

export async function listCampaigns(): Promise<CampaignRecord[]> {
  const result = await q<CampaignRecord>("SELECT * FROM campaigns ORDER BY created_at DESC");
  return result.rows;
}

export async function getCampaign(id: string): Promise<CampaignRecord | null> {
  return one<CampaignRecord>("SELECT * FROM campaigns WHERE id = $1", [id]);
}

export async function createCampaign(args: {
  name: string;
  templateId: string;
  importId: string;
  rate: number;
}): Promise<CampaignRecord> {
  const template = await one<TemplateRecord>("SELECT * FROM templates WHERE id = $1", [args.templateId]);
  if (!template) throw new Error("Template not found.");
  if (template.status !== "APPROVED") throw new Error("Only approved templates can be used in a campaign.");
  const rows = await q<{
    id: string;
    row_number: number;
    phone: string;
    params: Record<string, string>;
    media_url: string | null;
  }>(
    "SELECT id, row_number, phone, params, media_url FROM import_rows WHERE import_id = $1 AND status = 'VALID' ORDER BY row_number",
    [args.importId]
  );
  if (rows.rows.length === 0) throw new Error("This import has no valid recipients. Fix the mapping and validate again.");
  const campaignId = randomUUID();
  const rate = Math.max(1, Math.min(80, Number(args.rate) || 10));
  const cost = estimateCost(template.category, rows.rows.length);
  await q(
    "INSERT INTO campaigns (id, name, template_id, import_id, status, rate, total_count, estimated_cost, created_at, updated_at) VALUES ($1,$2,$3,$4,'DRAFT',$5,$6,$7,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
    [campaignId, args.name.trim() || template.name + " campaign", args.templateId, args.importId, rate, rows.rows.length, cost]
  );

  const db = getD1();
  let batch = [];
  for (const row of rows.rows) {
    batch.push(
      db
        .prepare(
          "INSERT OR IGNORE INTO campaign_recipients (id, campaign_id, row_number, phone, params, media_url, status, created_at, updated_at) VALUES (?,?,?,?,?,?,'PENDING',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
        )
        .bind(randomUUID(), campaignId, row.row_number, row.phone, JSON.stringify(row.params), row.media_url)
    );
    if (batch.length >= 50) {
      await db.batch(batch);
      batch = [];
    }
  }
  if (batch.length > 0) await db.batch(batch);

  await recountCampaign(campaignId);
  const campaign = await getCampaign(campaignId);
  if (!campaign) throw new Error("Campaign could not be created.");
  return campaign;
}

export async function startCampaign(id: string): Promise<CampaignRecord> {
  const campaign = await getCampaign(id);
  if (!campaign) throw new Error("Campaign not found.");
  if (!["DRAFT", "QUEUED", "PAUSED"].includes(campaign.status)) {
    throw new Error("This campaign cannot be started from its current state.");
  }
  if (campaign.total_count === 0) throw new Error("This campaign has no recipients.");
  await q("UPDATE campaigns SET status = 'QUEUED', error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id]);
  try {
    await enqueueCampaign(id);
  } catch (error) {
    console.error("Background runner unavailable, will pickup from cron", error);
  }
  const updated = await getCampaign(id);
  if (!updated) throw new Error("Campaign not found after start.");
  return updated;
}

export async function pauseCampaign(id: string): Promise<CampaignRecord> {
  await q("UPDATE campaigns SET status = 'PAUSED', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status IN ('RUNNING','QUEUED')", [id]);
  const campaign = await getCampaign(id);
  if (!campaign) throw new Error("Campaign not found.");
  return campaign;
}

export async function resumeCampaign(id: string): Promise<CampaignRecord> {
  return startCampaign(id);
}

export async function cancelCampaign(id: string): Promise<CampaignRecord> {
  await q("UPDATE campaigns SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id]);
  await q("UPDATE campaign_recipients SET status = 'SKIPPED', error_message = 'Campaign cancelled', updated_at = CURRENT_TIMESTAMP WHERE campaign_id = $1 AND status = 'PENDING'", [id]);
  await recountCampaign(id);
  const campaign = await getCampaign(id);
  if (!campaign) throw new Error("Campaign not found.");
  return campaign;
}

export async function recountCampaign(id: string): Promise<void> {
  const summary = await one<{
    total: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    skipped: number;
  }>(
    "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN status IN ('SENT','DELIVERED','READ') THEN 1 ELSE 0 END),0) AS sent, COALESCE(SUM(CASE WHEN status IN ('DELIVERED','READ') THEN 1 ELSE 0 END),0) AS delivered, COALESCE(SUM(CASE WHEN status = 'READ' THEN 1 ELSE 0 END),0) AS read, COALESCE(SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END),0) AS failed, COALESCE(SUM(CASE WHEN status = 'SKIPPED' THEN 1 ELSE 0 END),0) AS skipped FROM campaign_recipients WHERE campaign_id = $1",
    [id]
  );
  await q(
    "UPDATE campaigns SET total_count = $2, sent_count = $3, delivered_count = $4, read_count = $5, failed_count = $6, skipped_count = $7, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [
      id,
      Number(summary?.total || 0),
      Number(summary?.sent || 0),
      Number(summary?.delivered || 0),
      Number(summary?.read || 0),
      Number(summary?.failed || 0),
      Number(summary?.skipped || 0),
    ]
  );
}

export async function listRecipients(
  campaignId: string,
  page = 1,
  status = "ALL",
  pageSize = 25
): Promise<{ rows: CampaignRecipient[]; total: number }> {
  const offset = Math.max(0, (page - 1) * pageSize);
  const filtered = status && status !== "ALL";
  const countResult = filtered
    ? await q<{ count: number }>("SELECT COUNT(*) AS count FROM campaign_recipients WHERE campaign_id = $1 AND status = $2", [campaignId, status])
    : await q<{ count: number }>("SELECT COUNT(*) AS count FROM campaign_recipients WHERE campaign_id = $1", [campaignId]);
  const result = filtered
    ? await q<CampaignRecipient>(
        "SELECT * FROM campaign_recipients WHERE campaign_id = $1 AND status = $2 ORDER BY row_number LIMIT $3 OFFSET $4",
        [campaignId, status, pageSize, offset]
      )
    : await q<CampaignRecipient>(
        "SELECT * FROM campaign_recipients WHERE campaign_id = $1 ORDER BY row_number LIMIT $2 OFFSET $3",
        [campaignId, pageSize, offset]
      );
  return { rows: result.rows, total: Number(countResult.rows[0]?.count || 0) };
}

const RANK: Record<string, number> = { PENDING: 0, SENDING: 1, SENT: 2, DELIVERED: 3, READ: 4 };

export async function applyWebhookStatus(
  wamid: string,
  rawStatus: string,
  errorCode: string | null,
  errorMessage: string | null
): Promise<void> {
  const status = rawStatus.toUpperCase();
  const recipient = await one<CampaignRecipient>("SELECT * FROM campaign_recipients WHERE wamid = $1", [wamid]);
  if (!recipient) return;
  if (status === "FAILED") {
    await q(
      "UPDATE campaign_recipients SET status = 'FAILED', error_code = $2, error_message = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [recipient.id, errorCode, errorMessage]
    );
  } else {
    const currentRank = RANK[recipient.status] ?? 0;
    const nextRank = RANK[status] ?? -1;
    if (nextRank <= currentRank) return;
    await q(
      "UPDATE campaign_recipients SET status = $2, error_code = NULL, error_message = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [recipient.id, status]
    );
  }
  await recountCampaign(recipient.campaign_id);
}

export async function campaignStats(id: string): Promise<Record<string, number>> {
  const result = await q<{ status: string; count: number }>(
    "SELECT status, COUNT(*) AS count FROM campaign_recipients WHERE campaign_id = $1 GROUP BY status",
    [id]
  );
  const stats: Record<string, number> = {};
  for (const row of result.rows) stats[row.status] = Number(row.count);
  return stats;
}
