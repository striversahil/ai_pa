import { randomUUID } from "node:crypto";
import { execute, one, q } from "./db";
import {
  fetchMetaAdSets,
  fetchMetaAds,
  fetchMetaCampaigns,
  type GraphAd,
  type GraphAdSet,
  type GraphCampaign,
} from "./meta-ads-api";
import type {
  AdsDailyPoint,
  AdsStats,
  AdEntityLevel,
  AdStatus,
  MetaAdsConfig,
  MetaAdResponseRecord,
  MetaResponseType,
  StoredAd,
  StoredAdCampaign,
  StoredAdSet,
} from "./ads-types";

function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : null;
}

export async function listStoredCampaigns(): Promise<StoredAdCampaign[]> {
  const result = await q<StoredAdCampaign>(
    "SELECT * FROM meta_ads_campaigns ORDER BY COALESCE(created_time, synced_at) DESC, name ASC"
  );
  return result.rows;
}

export async function listStoredAdSets(): Promise<StoredAdSet[]> {
  const result = await q<StoredAdSet>(
    `SELECT s.*, c.name AS campaign_name
       FROM meta_ads_adsets s
       LEFT JOIN meta_ads_campaigns c ON c.meta_id = s.campaign_meta_id
      ORDER BY s.name ASC`
  );
  return result.rows;
}

export async function listStoredAds(): Promise<StoredAd[]> {
  const result = await q<StoredAd>(
    `SELECT a.*, s.name AS adset_name, c.name AS campaign_name
       FROM meta_ads_ads a
       LEFT JOIN meta_ads_adsets s ON s.meta_id = a.adset_meta_id
       LEFT JOIN meta_ads_campaigns c ON c.meta_id = a.campaign_meta_id
      ORDER BY a.name ASC`
  );
  return result.rows;
}

async function upsertCampaign(row: GraphCampaign): Promise<void> {
  await execute(
    `INSERT INTO meta_ads_campaigns
       (id, meta_id, name, objective, status, effective_status, daily_budget, lifetime_budget,
        special_ad_categories, created_time, synced_at, raw)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CURRENT_TIMESTAMP,$11)
     ON CONFLICT(meta_id) DO UPDATE SET
       name = excluded.name,
       objective = excluded.objective,
       status = excluded.status,
       effective_status = excluded.effective_status,
       daily_budget = excluded.daily_budget,
       lifetime_budget = excluded.lifetime_budget,
       special_ad_categories = excluded.special_ad_categories,
       created_time = excluded.created_time,
       synced_at = CURRENT_TIMESTAMP,
       raw = excluded.raw`,
    [
      randomUUID(),
      row.id,
      row.name || row.id,
      row.objective || null,
      row.status || null,
      row.effective_status || null,
      numOrNull(row.daily_budget),
      numOrNull(row.lifetime_budget),
      JSON.stringify(row.special_ad_categories ?? []),
      row.created_time || null,
      JSON.stringify(row),
    ]
  );
}

async function upsertAdSet(row: GraphAdSet): Promise<void> {
  await execute(
    `INSERT INTO meta_ads_adsets
       (id, meta_id, campaign_meta_id, name, status, effective_status, daily_budget,
        optimization_goal, billing_event, destination_type, targeting, promoted_object,
        start_time, end_time, synced_at, raw)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,CURRENT_TIMESTAMP,$15)
     ON CONFLICT(meta_id) DO UPDATE SET
       campaign_meta_id = excluded.campaign_meta_id,
       name = excluded.name,
       status = excluded.status,
       effective_status = excluded.effective_status,
       daily_budget = excluded.daily_budget,
       optimization_goal = excluded.optimization_goal,
       billing_event = excluded.billing_event,
       destination_type = excluded.destination_type,
       targeting = excluded.targeting,
       promoted_object = excluded.promoted_object,
       start_time = excluded.start_time,
       end_time = excluded.end_time,
       synced_at = CURRENT_TIMESTAMP,
       raw = excluded.raw`,
    [
      randomUUID(),
      row.id,
      row.campaign_id || "",
      row.name || row.id,
      row.status || null,
      row.effective_status || null,
      numOrNull(row.daily_budget),
      row.optimization_goal || null,
      row.billing_event || null,
      row.destination_type || null,
      JSON.stringify(row.targeting ?? {}),
      JSON.stringify(row.promoted_object ?? {}),
      row.start_time || null,
      row.end_time || null,
      JSON.stringify(row),
    ]
  );
}

async function upsertAd(row: GraphAd, campaignByAdSet: Map<string, string>): Promise<void> {
  const campaignId = row.campaign_id || (row.adset_id ? campaignByAdSet.get(row.adset_id) || null : null);
  await execute(
    `INSERT INTO meta_ads_ads
       (id, meta_id, adset_meta_id, campaign_meta_id, name, status, effective_status, creative_id, synced_at, raw)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CURRENT_TIMESTAMP,$9)
     ON CONFLICT(meta_id) DO UPDATE SET
       adset_meta_id = excluded.adset_meta_id,
       campaign_meta_id = excluded.campaign_meta_id,
       name = excluded.name,
       status = excluded.status,
       effective_status = excluded.effective_status,
       creative_id = excluded.creative_id,
       synced_at = CURRENT_TIMESTAMP,
       raw = excluded.raw`,
    [
      randomUUID(),
      row.id,
      row.adset_id || "",
      campaignId,
      row.name || row.id,
      row.status || null,
      row.effective_status || null,
      row.creative?.id || null,
      JSON.stringify(row),
    ]
  );
}

/** Pulls campaigns, ad sets and ads from Meta into the local mirror. */
export async function syncMetaAdsState(
  config: MetaAdsConfig
): Promise<{ campaigns: number; adsets: number; ads: number }> {
  const campaigns = await fetchMetaCampaigns(config);
  for (const row of campaigns) await upsertCampaign(row);
  const adsets = await fetchMetaAdSets(config);
  const campaignByAdSet = new Map<string, string>();
  for (const row of adsets) {
    if (row.id && row.campaign_id) campaignByAdSet.set(row.id, row.campaign_id);
    await upsertAdSet(row);
  }
  const ads = await fetchMetaAds(config);
  for (const row of ads) await upsertAd(row, campaignByAdSet);
  return { campaigns: campaigns.length, adsets: adsets.length, ads: ads.length };
}

export async function updateLocalAdStatus(
  level: AdEntityLevel,
  metaId: string,
  status: AdStatus
): Promise<void> {
  const table =
    level === "campaign" ? "meta_ads_campaigns" : level === "adset" ? "meta_ads_adsets" : "meta_ads_ads";
  await execute(
    `UPDATE ${table} SET status = $2, effective_status = $2, synced_at = CURRENT_TIMESTAMP WHERE meta_id = $1`,
    [metaId, status]
  );
}

export async function findMetaResponse(
  source: string,
  externalId: string
): Promise<MetaAdResponseRecord | null> {
  return one<MetaAdResponseRecord>(
    "SELECT * FROM meta_ad_responses WHERE source = $1 AND external_id = $2",
    [source, externalId]
  );
}

export interface MetaResponseInput {
  type: MetaResponseType;
  source: string;
  externalId: string;
  campaignMetaId?: string | null;
  adsetMetaId?: string | null;
  adMetaId?: string | null;
  formId?: string | null;
  ctwaClid?: string | null;
  campaignName?: string | null;
  adName?: string | null;
  headline?: string | null;
  landingLinkId?: string | null;
  leadId?: string | null;
  contactId?: string | null;
  conversationId?: string | null;
  payload?: unknown;
  createdAt?: string | null;
}

/** Upserts one ad response, keeping any earlier lead linkage. */
export async function recordMetaResponse(input: MetaResponseInput): Promise<void> {
  await execute(
    `INSERT INTO meta_ad_responses
       (id, type, source, external_id, campaign_meta_id, adset_meta_id, ad_meta_id, form_id,
        ctwa_clid, campaign_name, ad_name, headline, landing_link_id, lead_id, contact_id,
        conversation_id, payload, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, COALESCE($18, CURRENT_TIMESTAMP))
     ON CONFLICT(source, external_id) DO UPDATE SET
       type = excluded.type,
       campaign_meta_id = COALESCE(excluded.campaign_meta_id, meta_ad_responses.campaign_meta_id),
       adset_meta_id = COALESCE(excluded.adset_meta_id, meta_ad_responses.adset_meta_id),
       ad_meta_id = COALESCE(excluded.ad_meta_id, meta_ad_responses.ad_meta_id),
       form_id = COALESCE(excluded.form_id, meta_ad_responses.form_id),
       ctwa_clid = COALESCE(excluded.ctwa_clid, meta_ad_responses.ctwa_clid),
       campaign_name = COALESCE(excluded.campaign_name, meta_ad_responses.campaign_name),
       ad_name = COALESCE(excluded.ad_name, meta_ad_responses.ad_name),
       headline = COALESCE(excluded.headline, meta_ad_responses.headline),
       landing_link_id = COALESCE(excluded.landing_link_id, meta_ad_responses.landing_link_id),
       lead_id = COALESCE(excluded.lead_id, meta_ad_responses.lead_id),
       contact_id = COALESCE(excluded.contact_id, meta_ad_responses.contact_id),
       conversation_id = COALESCE(excluded.conversation_id, meta_ad_responses.conversation_id),
       payload = excluded.payload`,
    [
      randomUUID(),
      input.type,
      input.source,
      input.externalId,
      input.campaignMetaId || null,
      input.adsetMetaId || null,
      input.adMetaId || null,
      input.formId || null,
      input.ctwaClid || null,
      input.campaignName || null,
      input.adName || null,
      input.headline || null,
      input.landingLinkId || null,
      input.leadId || null,
      input.contactId || null,
      input.conversationId || null,
      JSON.stringify(input.payload ?? {}),
      input.createdAt || null,
    ]
  );
}

export async function listMetaResponses(
  limit = 100,
  type?: MetaResponseType | "ALL"
): Promise<MetaAdResponseRecord[]> {
  const params: unknown[] = [];
  let where = "";
  if (type && type !== "ALL") {
    params.push(type);
    where = " WHERE r.type = $" + params.length;
  }
  params.push(Math.max(1, Math.min(200, limit)));
  const result = await q<MetaAdResponseRecord>(
    `SELECT r.*, l.title AS lead_title, l.status AS lead_status,
            ct.name AS contact_name, ct.phone AS contact_phone, ct.email AS contact_email
       FROM meta_ad_responses r
       LEFT JOIN leads l ON l.id = r.lead_id
       LEFT JOIN contacts ct ON ct.id = r.contact_id
       ${where}
      ORDER BY r.created_at DESC
      LIMIT $${params.length}`,
    params
  );
  return result.rows;
}

export async function getMetaResponseForLead(
  leadId: string,
  type?: MetaResponseType
): Promise<MetaAdResponseRecord | null> {
  if (type) {
    return one<MetaAdResponseRecord>(
      `SELECT * FROM meta_ad_responses
        WHERE lead_id = $1 AND type = $2
        ORDER BY created_at DESC LIMIT 1`,
      [leadId, type]
    );
  }
  return one<MetaAdResponseRecord>(
    "SELECT * FROM meta_ad_responses WHERE lead_id = $1 ORDER BY created_at DESC LIMIT 1",
    [leadId]
  );
}

export async function getLastAdsSyncedAt(): Promise<string | null> {
  const row = await one<{ last: string | null }>(
    `SELECT MAX(synced_at) AS last FROM (
       SELECT MAX(synced_at) AS synced_at FROM meta_ads_campaigns
       UNION ALL SELECT MAX(synced_at) FROM meta_ads_adsets
       UNION ALL SELECT MAX(synced_at) FROM meta_ads_ads
     )`
  );
  return row?.last || null;
}

export async function getAdsStats(): Promise<AdsStats> {
  const responseCounts = await q<{ type: string; count: number }>(
    "SELECT type, COUNT(*) AS count FROM meta_ad_responses GROUP BY type"
  );
  const eventCounts = await q<{ event_type: string; count: number }>(
    "SELECT event_type, COUNT(*) AS count FROM tracking_events GROUP BY event_type"
  );
  const entityCounts = await one<{ campaigns: number; adsets: number; ads: number }>(
    `SELECT
       (SELECT COUNT(*) FROM meta_ads_campaigns) AS campaigns,
       (SELECT COUNT(*) FROM meta_ads_adsets) AS adsets,
       (SELECT COUNT(*) FROM meta_ads_ads) AS ads`
  );
  const linkCounts = await one<{ clicks: number }>(
    "SELECT COALESCE(SUM(clicks), 0) AS clicks FROM tracking_links"
  );
  const byType = new Map(responseCounts.rows.map((row) => [row.type, Number(row.count)]));
  const byEvent = new Map(eventCounts.rows.map((row) => [row.event_type, Number(row.count)]));
  const totalResponses = Array.from(byType.values()).reduce((sum, value) => sum + value, 0);
  const totalEvents = Array.from(byEvent.values()).reduce((sum, value) => sum + value, 0);
  return {
    campaigns: Number(entityCounts?.campaigns || 0),
    adsets: Number(entityCounts?.adsets || 0),
    ads: Number(entityCounts?.ads || 0),
    responses: totalResponses,
    leadAds: byType.get("LEAD_AD") || 0,
    ctwa: byType.get("CTWA") || 0,
    landingForms: byType.get("LANDING_FORM") || 0,
    linkClicks: Math.max(Number(linkCounts?.clicks || 0), byEvent.get("CLICK") || 0),
    pageViews: byEvent.get("PAGE_VIEW") || 0,
    formSubmits: byEvent.get("FORM_SUBMIT") || 0,
    whatsappClicks: byEvent.get("WHATSAPP_CLICK") || 0,
    trackingEvents: totalEvents,
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export async function getAdsDaily(days = 14): Promise<AdsDailyPoint[]> {
  const [responses, visits] = await Promise.all([
    q<{ day: string; count: number }>(
      "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS count FROM meta_ad_responses GROUP BY substr(created_at, 1, 10)"
    ),
    q<{ day: string; count: number }>(
      "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS count FROM tracking_events WHERE event_type IN ('PAGE_VIEW','CLICK','FORM_SUBMIT','LEAD') GROUP BY substr(created_at, 1, 10)"
    ),
  ]);
  const responseMap = new Map(responses.rows.map((row) => [row.day, Number(row.count)]));
  const visitMap = new Map(visits.rows.map((row) => [row.day, Number(row.count)]));
  const points: AdsDailyPoint[] = [];
  const today = new Date();
  for (let index = days - 1; index >= 0; index -= 1) {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - index));
    const key = date.toISOString().slice(0, 10);
    points.push({
      date: key,
      label: String(date.getUTCDate()).padStart(2, "0") + " " + MONTHS[date.getUTCMonth()],
      responses: responseMap.get(key) || 0,
      visits: visitMap.get(key) || 0,
    });
  }
  return points;
}
