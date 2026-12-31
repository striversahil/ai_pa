import { execute, initDb, q, one } from "./db";
import { getMetaSettings } from "./settings";
import { MetaError, sendTemplateMessage, sleep } from "./meta";
import { buildSendComponents } from "./template-payload";
import { getCampaign, recountCampaign } from "./campaigns";
import { recordCampaignSend } from "./campaign-send";
import { emitWebhookEvent } from "./webhook-events";
import type { CampaignRecord, CampaignRecipient, TemplateRecord } from "./types";

const FATAL_CODES = new Set([190, 368, 131051, 132001, 132015, 132016]);

/** A claim older than this is considered abandoned by a dead isolate. */
const STALE_CLAIM_MINUTES = 2;
const MAX_ATTEMPTS = 3;
/** Only campaigns started this recently are safe to resume. */
const RETRY_WINDOW_MINUTES = 60;

async function failCampaign(id: string, message: string): Promise<void> {
  await q("UPDATE campaigns SET status = 'FAILED', error = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [id, message]);
  await emitWebhookEvent("campaign.status_changed", { campaign_id: id, status: "FAILED", error: message });
}

async function emitStatus(campaign: CampaignRecord): Promise<void> {
  await emitWebhookEvent("campaign.status_changed", {
    campaign_id: campaign.id,
    name: campaign.name,
    status: campaign.status,
    sent_count: campaign.sent_count,
    failed_count: campaign.failed_count,
    total_count: campaign.total_count,
  });
}

/**
 * Reclaim recipients that a killed isolate left in SENDING. Without this a
 * campaign can never observe "no pending work" and stays RUNNING forever,
 * permanently occupying the cron queue.
 *
 * A stale claim is only retried when the campaign is still recent. Resending
 * the last message of a week-old campaign would deliver a stale offer, so
 * those are failed instead and the campaign is closed.
 */
export async function reclaimStaleSends(): Promise<{ retried: number; failed: number }> {
  const stale = `datetime(updated_at) < datetime('now','-${STALE_CLAIM_MINUTES} minutes')`;
  const freshCampaign = `campaign_id IN (
      SELECT id FROM campaigns
       WHERE datetime(COALESCE(started_at, updated_at)) >= datetime('now','-${RETRY_WINDOW_MINUTES} minutes')
    )`;

  const failed = await execute(
    `UPDATE campaign_recipients
        SET status = 'FAILED',
            error_message = COALESCE(error_message, 'Send was interrupted; the campaign is too old to retry safely'),
            updated_at = CURRENT_TIMESTAMP
      WHERE status = 'SENDING'
        AND ${stale}
        AND NOT ${freshCampaign}`
  );
  const exhausted = await execute(
    `UPDATE campaign_recipients
        SET status = 'FAILED',
            error_message = COALESCE(error_message, 'Send was interrupted before Meta confirmed it'),
            updated_at = CURRENT_TIMESTAMP
      WHERE status = 'SENDING'
        AND attempts >= ${MAX_ATTEMPTS}
        AND ${stale}`
  );
  const retried = await execute(
    `UPDATE campaign_recipients
        SET status = 'PENDING',
            updated_at = CURRENT_TIMESTAMP
      WHERE status = 'SENDING'
        AND attempts < ${MAX_ATTEMPTS}
        AND ${stale}
        AND ${freshCampaign}`
  );
  return { retried, failed: failed + exhausted };
}

/** Close campaigns whose recipients are all in a final state, then fix counts. */
export async function completeFinishedCampaigns(): Promise<number> {
  const closed = await q<{ id: string }>(
    `UPDATE campaigns
        SET status = 'COMPLETED',
            completed_at = COALESCE(completed_at, CURRENT_TIMESTAMP),
            updated_at = CURRENT_TIMESTAMP
      WHERE status IN ('QUEUED','RUNNING')
        AND EXISTS (SELECT 1 FROM campaign_recipients r WHERE r.campaign_id = campaigns.id)
        AND NOT EXISTS (
          SELECT 1 FROM campaign_recipients r
           WHERE r.campaign_id = campaigns.id AND r.status IN ('PENDING','SENDING')
        )
      RETURNING id`
  );
  for (const row of closed.rows) await recountCampaign(row.id);
  return closed.rows.length;
}

export interface CampaignSliceResult {
  campaignId: string;
  done: boolean;
  processed: number;
  pending: number;
  status: string;
}

export async function runCampaignSlice(
  campaignId: string,
  max = 30,
  deadline = Date.now() + 20000
): Promise<CampaignSliceResult> {
  await initDb();
  let campaign = await getCampaign(campaignId);
  if (!campaign) {
    return { campaignId, done: true, processed: 0, pending: 0, status: "MISSING" };
  }
  if (!["QUEUED", "RUNNING"].includes(campaign.status)) {
    return { campaignId, done: true, processed: 0, pending: 0, status: campaign.status };
  }

  const template = await one<TemplateRecord>("SELECT * FROM templates WHERE id = $1", [campaign.template_id]);
  if (!template) {
    await failCampaign(campaignId, "The template for this campaign no longer exists.");
    return { campaignId, done: true, processed: 0, pending: 0, status: "FAILED" };
  }
  if (template.status !== "APPROVED") {
    await failCampaign(campaignId, "The template is not approved by Meta.");
    return { campaignId, done: true, processed: 0, pending: 0, status: "FAILED" };
  }

  const config = await getMetaSettings();
  const rate = Math.max(1, Math.min(80, Math.round(campaign.rate || 10)));
  const delay = Math.max(20, Math.round(1000 / rate));
  await q(
    "UPDATE campaigns SET status = 'RUNNING', started_at = COALESCE(started_at, CURRENT_TIMESTAMP), error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [campaignId]
  );

  let processed = 0;
  for (let index = 0; index < max; index += 1) {
    // Stop claiming new work before the isolate is killed. Leftover rows stay
    // PENDING (safe) instead of being stranded in SENDING.
    if (Date.now() >= deadline) break;
    const fresh = await one<{ status: string }>("SELECT status FROM campaigns WHERE id = $1", [campaignId]);
    if (!fresh || ["PAUSED", "CANCELLED", "COMPLETED", "FAILED"].includes(fresh.status)) break;

    const claimed = await q<CampaignRecipient>(
      "UPDATE campaign_recipients SET status = 'SENDING', attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP WHERE id = (SELECT id FROM campaign_recipients WHERE campaign_id = $1 AND status = 'PENDING' ORDER BY row_number LIMIT 1) AND status = 'PENDING' RETURNING *",
      [campaignId]
    );
    const item = claimed.rows[0];
    if (!item) break;

    try {
      const components = buildSendComponents(template, item.params || {}, item.media_url);
      const result = await sendTemplateMessage(config, {
        to: item.phone,
        templateName: template.name,
        language: template.language,
        components,
      });
      await q(
        "UPDATE campaign_recipients SET status = $2, wamid = $3, error_code = NULL, error_message = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
        [item.id, result.status, result.wamid]
      );
      try {
        await recordCampaignSend({
          campaign,
          template,
          recipient: { ...item, status: result.status, wamid: result.wamid },
          wamid: result.wamid,
          status: result.status,
        });
      } catch (error) {
        console.error("[campaign] could not record inbox message", {
          campaignId,
          recipientId: item.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    } catch (error) {
      const metaError =
        error instanceof MetaError
          ? error
          : new MetaError(error instanceof Error ? error.message : "Unknown send error", {
              retryable: /fetch failed|timeout|ECONN|network/i.test(
                error instanceof Error ? error.message : ""
              ),
            });
      if (metaError.code && FATAL_CODES.has(metaError.code)) {
        await q(
          "UPDATE campaign_recipients SET status = 'FAILED', error_code = $2, error_message = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
          [item.id, String(metaError.code), metaError.message]
        );
        await failCampaign(campaignId, metaError.title + ": " + metaError.message);
        console.error("[campaign] fatal error", metaError.code, metaError.message);
        break;
      }
      if (metaError.retryable && item.attempts < 3) {
        await q(
          "UPDATE campaign_recipients SET status = 'PENDING', error_code = $2, error_message = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
          [item.id, metaError.code ? String(metaError.code) : null, metaError.message]
        );
        await sleep(300 * item.attempts);
      } else {
        await q(
          "UPDATE campaign_recipients SET status = 'FAILED', error_code = $2, error_message = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
          [item.id, metaError.code ? String(metaError.code) : null, metaError.message]
        );
      }
    }

    processed += 1;
    await sleep(delay);
  }

  await recountCampaign(campaignId);
  campaign = await getCampaign(campaignId);
  const pendingRow = await one<{ count: number }>(
    "SELECT COUNT(*) AS count FROM campaign_recipients WHERE campaign_id = $1 AND status IN ('PENDING','SENDING')",
    [campaignId]
  );
  const pending = Number(pendingRow?.count || 0);

  if (campaign && campaign.status === "RUNNING" && pending === 0) {
    await q("UPDATE campaigns SET status = 'COMPLETED', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [campaignId]);
    campaign = (await getCampaign(campaignId)) as CampaignRecord;
    await emitStatus(campaign);
  }

  return {
    campaignId,
    done: !campaign || campaign.status !== "RUNNING" || pending === 0 || processed < max,
    processed,
    pending,
    status: campaign?.status || "MISSING",
  };
}

export async function runDueCampaigns(
  maxCampaigns = 4,
  maxPerCampaign = 40,
  budgetMs = 22000
): Promise<CampaignSliceResult[]> {
  await initDb();
  const deadline = Date.now() + budgetMs;
  await reclaimStaleSends();
  await completeFinishedCampaigns();

  const due = await q<{ id: string }>(
    // Oldest started campaign first, so a long-running campaign cannot starve
    // newer ones the way a stuck row used to.
    "SELECT id FROM campaigns WHERE status IN ('QUEUED','RUNNING') ORDER BY COALESCE(started_at, updated_at) ASC LIMIT $1",
    [maxCampaigns]
  );
  const results: CampaignSliceResult[] = [];
  for (const row of due.rows) {
    if (Date.now() >= deadline) break;
    results.push(await runCampaignSlice(row.id, maxPerCampaign, deadline));
  }
  await completeFinishedCampaigns();
  return results;
}
