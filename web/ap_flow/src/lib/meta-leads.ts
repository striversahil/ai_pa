import { one } from "./db";
import { getMetaAdsSettings, getMetaSettings } from "./settings";
import { ingestLead } from "./lead-ingest";
import { createLeadEvent } from "./leads";
import { attributionForMetaLead, saveLeadAttribution } from "./attribution";
import { fetchLeadGenData, sendMetaEvents } from "./meta-ads-api";
import { findMetaResponse, getMetaResponseForLead, recordMetaResponse } from "./ads-store";
import { buildCtwaCapiPayload, deriveConversionEvent, parseLeadGenData, parseReferral } from "./ads-utils";
import type { MetaAdResponseRecord } from "./ads-types";
import type { MetaResponseInput } from "./ads-store";
import type { LeadRecord } from "./types";

function str(value: unknown, max = 100): string {
  return String(value ?? "").trim().slice(0, max);
}

function occurredIso(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" || /^\d{10,13}$/.test(String(value))) {
    const raw = Number(value);
    const date = new Date(raw < 1e12 ? raw * 1000 : raw);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function resolveAdAttribution(ids: {
  adId?: string | null;
  adsetId?: string | null;
  campaignId?: string | null;
  formId?: string | null;
}): Promise<{
  campaignMetaId: string | null;
  adsetMetaId: string | null;
  adMetaId: string | null;
  campaignName: string | null;
  adName: string | null;
}> {
  let campaignMetaId = ids.campaignId || null;
  let adsetMetaId = ids.adsetId || null;
  let adName: string | null = null;
  if (ids.adId) {
    const ad = await one<{ name: string; adset_meta_id: string | null; campaign_meta_id: string | null }>(
      "SELECT name, adset_meta_id, campaign_meta_id FROM meta_ads_ads WHERE meta_id = $1",
      [ids.adId]
    );
    if (ad) {
      adName = ad.name;
      adsetMetaId = adsetMetaId || ad.adset_meta_id;
      campaignMetaId = campaignMetaId || ad.campaign_meta_id;
    }
  }
  if (!campaignMetaId && adsetMetaId) {
    const adset = await one<{ campaign_meta_id: string }>(
      "SELECT campaign_meta_id FROM meta_ads_adsets WHERE meta_id = $1",
      [adsetMetaId]
    );
    campaignMetaId = adset?.campaign_meta_id || null;
  }
  let campaignName: string | null = null;
  if (campaignMetaId) {
    const campaign = await one<{ name: string }>(
      "SELECT name FROM meta_ads_campaigns WHERE meta_id = $1",
      [campaignMetaId]
    );
    campaignName = campaign?.name || null;
  }
  return { campaignMetaId, adsetMetaId, adMetaId: ids.adId || null, campaignName, adName };
}

/**
 * Handles Meta's `leadgen` webhook: fetches the full lead from Graph, ingests
 * it into the global inbox and records it as a Meta Ads response.
 */
export async function handleLeadGenWebhook(value: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const leadgenId = str(value.leadgen_id, 80);
  if (!leadgenId) return null;
  const existing = await findMetaResponse("leadgen", leadgenId);
  if (existing?.lead_id) return { duplicate: true, leadId: existing.lead_id };

  const config = await getMetaAdsSettings();
  if (!config.accessToken) throw new Error("Meta access token is not configured for Lead Ads.");
  const raw = await fetchLeadGenData(config, leadgenId);
  const parsed = parseLeadGenData(raw);
  const attribution = await resolveAdAttribution({
    adId: str(raw.ad_id || value.ad_id, 80) || null,
    adsetId: str(raw.adset_id || value.adgroup_id || value.adset_id, 80) || null,
    campaignId: str(raw.campaign_id || value.campaign_id, 80) || null,
    formId: str(raw.form_id || value.form_id, 80) || null,
  });
  const formId = str(raw.form_id || value.form_id, 80) || null;
  const createdTime = occurredIso(raw.created_time || value.created_time) || new Date().toISOString();
  const titleKey = ["product", "product_name", "requirement", "subject", "service"].find(
    (key) => parsed.customs[key]
  );
  const title = (titleKey ? parsed.customs[titleKey] : "Meta Lead Ad").slice(0, 160);

  const ingested = await ingestLead({
    channel: "META_ADS",
    sourceId: "builtin:meta_ads",
    externalId: "leadgen:" + leadgenId,
    title,
    description: parsed.description || null,
    contact: {
      name: parsed.name,
      phone: parsed.phone,
      email: parsed.email,
      company: parsed.company,
    },
    payload: {
      provider: "meta_leadgen",
      leadgen_id: leadgenId,
      form_id: formId,
      campaign_id: attribution.campaignMetaId,
      adset_id: attribution.adsetMetaId,
      ad_id: attribution.adMetaId,
      answers: parsed.answers,
      raw,
    },
    occurredAt: createdTime,
    actor: "meta",
    attribution: attributionForMetaLead({
      campaignMetaId: attribution.campaignMetaId,
      campaignName: attribution.campaignName,
      adMetaId: attribution.adMetaId,
      adName: attribution.adName,
      headline: title,
      createdAt: createdTime,
    }),
  });

  await recordMetaResponse({
    type: "LEAD_AD",
    source: "leadgen",
    externalId: leadgenId,
    campaignMetaId: attribution.campaignMetaId,
    adsetMetaId: attribution.adsetMetaId,
    adMetaId: attribution.adMetaId,
    formId,
    campaignName: attribution.campaignName,
    adName: attribution.adName,
    headline: title,
    leadId: ingested.lead.id,
    contactId: ingested.lead.contact_id,
    conversationId: ingested.conversationId,
    payload: {
      webhook: value,
      raw,
      answers: parsed.answers,
      created_time: createdTime,
    },
    createdAt: createdTime,
  });
  return { leadId: ingested.lead.id, created: ingested.created };
}

/**
 * Captures the Click-to-WhatsApp referral attached to the first inbound
 * message and links it to the lead/conversation in the inbox.
 */
export async function handleWhatsAppReferral(args: {
  conversationId?: string | null;
  phone: string;
  wamid: string;
  referral: unknown;
  occurredAt?: Date;
}): Promise<Record<string, unknown> | null> {
  const parsed = parseReferral(args.referral);
  if (!parsed) return null;
  const existing = await findMetaResponse("whatsapp_referral", args.wamid);
  if (existing) return { duplicate: true, responseId: existing.id };

  const conversation = args.conversationId
    ? await one<{ id: string; lead_id: string | null; contact_id: string | null }>(
        "SELECT id, lead_id, contact_id FROM conversations WHERE id = $1",
        [args.conversationId]
      )
    : await one<{ id: string; lead_id: string | null; contact_id: string | null }>(
        "SELECT id, lead_id, contact_id FROM conversations WHERE phone = $1",
        [args.phone]
      );
  const attribution = await resolveAdAttribution({ adId: parsed.adId || null });
  const raw = args.referral && typeof args.referral === "object"
    ? (args.referral as Record<string, unknown>)
    : {};

  await recordMetaResponse({
    type: "CTWA",
    source: "whatsapp_referral",
    externalId: args.wamid,
    campaignMetaId: attribution.campaignMetaId,
    adsetMetaId: attribution.adsetMetaId,
    adMetaId: attribution.adMetaId,
    ctwaClid: parsed.ctwaClid || null,
    campaignName: attribution.campaignName,
    adName: attribution.adName,
    headline: parsed.headline || null,
    leadId: conversation?.lead_id || null,
    contactId: conversation?.contact_id || null,
    conversationId: conversation?.id || null,
    payload: {
      referral: raw,
      message_id: args.wamid,
      source_url: parsed.sourceUrl,
      source_type: parsed.sourceType,
      media_type: parsed.mediaType,
      body: parsed.body,
      ads_context_data: raw.ads_context_data,
    },
    createdAt: (args.occurredAt || new Date()).toISOString(),
  });

  if (conversation?.lead_id) {
    await saveLeadAttribution({
      leadId: conversation.lead_id,
      conversationId: conversation.id,
      attribution: {
        kind: "meta",
        channelLabel: "Meta Ads",
        campaignId: attribution.campaignMetaId,
        campaignName: attribution.campaignName || "",
        adId: attribution.adMetaId,
        adName: attribution.adName || "",
        templateId: null,
        templateName: "",
        subject: "",
        sentAt: (args.occurredAt || new Date()).toISOString(),
        matchedBy: "ctwa_referral",
        messageId: null,
        wamid: args.wamid,
        conversationId: conversation.id,
        details: {
          ...(parsed.ctwaClid ? { ctwa_clid: parsed.ctwaClid } : {}),
          ...(parsed.headline ? { headline: parsed.headline } : {}),
        },
      },
    });
    await createLeadEvent({
      leadId: conversation.lead_id,
      contactId: conversation.contact_id,
      conversationId: conversation.id,
      type: "AD_REFERRAL",
      channel: "META_ADS",
      actor: "meta",
      summary:
        "Click-to-WhatsApp ad" + (parsed.headline ? ": " + parsed.headline : parsed.adId ? " · ad " + parsed.adId : ""),
      detail: parsed.body || parsed.sourceUrl || null,
      payload: {
        ctwa_clid: parsed.ctwaClid || null,
        ad_id: parsed.adId || null,
        source_url: parsed.sourceUrl || null,
        source_type: parsed.sourceType || null,
        headline: parsed.headline || null,
      },
      createdAt: (args.occurredAt || new Date()).toISOString(),
    });
  }

  if (parsed.ctwaClid) {
    await sendCtwaConversionEvent({
      eventName: "LeadSubmitted",
      ctwaClid: parsed.ctwaClid,
      leadId: conversation?.lead_id || null,
      eventTime: args.occurredAt || new Date(),
      eventId: "ctwa-lead:" + args.wamid,
    });
  }
  return { response: true, leadId: conversation?.lead_id || null };
}

export interface CapiResult {
  sent: boolean;
  skipped?: string;
  received?: number;
}

/**
 * Sends a Conversions API for Business Messaging event for a CTWA lead.
 * Best effort: never throws, so webhooks and lead edits are not blocked.
 */
export async function sendCtwaConversionEvent(args: {
  eventName: string;
  ctwaClid?: string | null;
  leadId?: string | null;
  eventTime?: Date | string | null;
  eventId?: string;
  value?: number | null;
  currency?: string | null;
}): Promise<CapiResult> {
  try {
    const config = await getMetaAdsSettings();
    const meta = await getMetaSettings();
    if (!config.pixelId) return { sent: false, skipped: "no dataset id" };
    if (!config.accessToken) return { sent: false, skipped: "no token" };
    if (!meta.wabaId) return { sent: false, skipped: "no WhatsApp Business Account ID" };
    let ctwaClid = args.ctwaClid || null;
    if (!ctwaClid && args.leadId) {
      const response = await getMetaResponseForLead(args.leadId, "CTWA");
      ctwaClid = response?.ctwa_clid || null;
    }
    if (!ctwaClid) return { sent: false, skipped: "no ctwa_clid" };
    const payload = buildCtwaCapiPayload({
      eventName: args.eventName,
      eventTime: args.eventTime || new Date(),
      wabaId: meta.wabaId,
      ctwaClid,
      eventId: args.eventId,
      value: args.value,
      currency: args.currency,
    });
    const result = await sendMetaEvents(config, payload);
    return { sent: true, received: result.events_received ?? 0 };
  } catch (error) {
    console.error("[meta-capi] event failed", {
      eventName: args.eventName,
      error: error instanceof Error ? error.message : String(error),
    });
    return { sent: false, skipped: error instanceof Error ? error.message : "send failed" };
  }
}

/** Reports stage changes (qualified / won) back to Meta for CTWA leads. */
export async function reportLeadStageConversion(lead: LeadRecord): Promise<CapiResult | null> {
  const eventName = deriveConversionEvent(lead.status);
  if (!eventName) return null;
  const response = await getMetaResponseForLead(lead.id, "CTWA");
  if (!response || !response.ctwa_clid) return null;
  return sendCtwaConversionEvent({
    eventName,
    ctwaClid: response.ctwa_clid,
    leadId: lead.id,
    eventTime: new Date(),
    eventId: `lead:${lead.id}:${eventName}`,
    value: eventName === "Purchase" && typeof lead.value === "number" ? lead.value : null,
    currency: lead.currency || "INR",
  });
}

export type { MetaAdResponseRecord, MetaResponseInput };
