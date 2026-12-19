import { randomUUID } from "node:crypto";
import { execute, q } from "./db";
import { ingestLead } from "./lead-ingest";
import { recordMetaResponse } from "./ads-store";
import { normalizePhone } from "./phone";
import { getSendingSettings } from "./settings";
import { emitWebhookEvent } from "./webhook-events";
import { extractTrackingParams, normalizeTrackingEvent, type TrackingParams } from "./ads-utils";
import type { TrackingLinkRecord } from "./ads-types";
import {
  getTrackingLinkBySlug,
  insertTrackingEvent,
  linkDefaults,
  mergedUtm,
} from "./tracking";

function clean(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

export interface PublicTrackInput {
  slug?: unknown;
  sessionId?: unknown;
  event?: unknown;
  url?: unknown;
  referrer?: unknown;
  meta?: unknown;
  lead?: {
    name?: unknown;
    phone?: unknown;
    email?: unknown;
    company?: unknown;
    message?: unknown;
    title?: unknown;
  };
}

export interface PublicTrackResult {
  ok: boolean;
  error?: string;
  status: number;
  eventId?: string;
  leadId?: string | null;
  created?: boolean;
  leadError?: string;
}

async function ingestLandingLead(
  link: TrackingLinkRecord,
  eventId: string,
  sessionId: string,
  utm: TrackingParams,
  input: PublicTrackInput,
  landingUrl: string | null,
  referrer: string | null
): Promise<{ leadId: string | null; contactId: string | null; conversationId: string | null; created: boolean; error?: string }> {
  const lead = input.lead || {};
  const name = clean(lead.name, 160);
  const phone = clean(lead.phone, 40);
  const email = clean(lead.email, 160);
  const company = clean(lead.company, 160);
  const message = clean(lead.message, 2000);
  if (!name && !phone && !email) return { leadId: null, contactId: null, conversationId: null, created: false };
  const sending = await getSendingSettings();
  const normalizedPhone = phone ? normalizePhone(phone, sending.defaultCountry) : null;
  const externalId = "landing:" + link.slug + ":" + (normalizedPhone || email || sessionId);
  try {
    const result = await ingestLead({
      channel: "META_ADS",
      sourceId: "builtin:meta_ads",
      externalId,
      title: clean(lead.title, 160) || link.name,
      description: message || null,
      contact: { name, phone, email, company },
      payload: {
        tracking: { slug: link.slug, link_id: link.id, session_id: sessionId, ...utm },
        landing_url: landingUrl,
        referrer,
        event_id: eventId,
      },
      occurredAt: new Date().toISOString(),
      actor: "landing",
      defaultCountry: sending.defaultCountry,
    });
    await recordMetaResponse({
      type: "LANDING_FORM",
      source: "landing",
      externalId: "landing:" + result.lead.id,
      campaignMetaId: link.meta_campaign_id,
      adsetMetaId: link.meta_adset_id,
      adMetaId: link.meta_ad_id,
      headline: link.name,
      landingLinkId: link.id,
      leadId: result.lead.id,
      contactId: result.lead.contact_id,
      conversationId: result.conversationId,
      payload: {
        title: name || email || phone,
        message: message || null,
        landing_url: landingUrl,
        utm,
        session_id: sessionId,
      },
    });
    if (result.created) {
      await execute(
        "UPDATE tracking_links SET leads = leads + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
        [link.id]
      );
      await emitWebhookEvent(
        "tracking.lead_created",
        { lead: result.lead, slug: link.slug, link_id: link.id, session_id: sessionId, utm },
        { channels: ["META_ADS"] }
      );
    }
    return {
      leadId: result.lead.id,
      contactId: result.lead.contact_id,
      conversationId: result.conversationId,
      created: result.created,
    };
  } catch (error) {
    return {
      leadId: null,
      contactId: null,
      conversationId: null,
      created: false,
      error: error instanceof Error ? error.message : "Could not save the landing lead.",
    };
  }
}

/** Records a landing page event and optionally ingests the submitted lead. */
export async function recordPublicTrackingEvent(
  input: PublicTrackInput,
  userAgent?: string | null
): Promise<PublicTrackResult> {
  const eventType = normalizeTrackingEvent(input.event);
  if (!eventType) return { ok: false, status: 400, error: "Unknown tracking event." };
  const slug = clean(input.slug, 80);
  if (!slug) return { ok: false, status: 400, error: "Tracking link slug is required." };
  const link = await getTrackingLinkBySlug(slug);
  if (!link) return { ok: false, status: 404, error: "Unknown tracking link." };
  if (!link.enabled) return { ok: false, status: 410, error: "Tracking link is disabled." };

  const sessionId = clean(input.sessionId, 80) || randomUUID().replace(/-/g, "").slice(0, 24);
  const metaSource = (input.meta && typeof input.meta === "object"
    ? (input.meta as Record<string, unknown>)
    : {}) as Record<string, unknown>;
  const incoming = extractTrackingParams(metaSource);
  const utm = mergedUtm(link, incoming);
  const landingUrl = clean(input.url, 1000) || null;
  const referrer = clean(input.referrer, 1000) || null;
  const eventId = await insertTrackingEvent({
    link,
    slug: link.slug,
    sessionId,
    eventType,
    destinationUrl: link.destination_url,
    landingUrl,
    referrer,
    utm,
    ctwaClid: clean(metaSource.ctwa_clid, 500) || null,
    metadata: { incoming, meta: metaSource },
    userAgent,
  });

  if (eventType === "LEAD" || eventType === "FORM_SUBMIT") {
    const result = await ingestLandingLead(link, eventId, sessionId, utm, input, landingUrl, referrer);
    if (result.leadId) {
      await execute("UPDATE tracking_events SET lead_id = $2, contact_id = $3 WHERE id = $1", [
        eventId,
        result.leadId,
        result.contactId,
      ]);
    }
    return {
      ok: true,
      status: 200,
      eventId,
      leadId: result.leadId,
      created: result.created,
      ...(result.error ? { leadError: result.error } : {}),
    };
  }
  return { ok: true, status: 200, eventId, leadId: null };
}
