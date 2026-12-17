import { randomBytes, randomUUID } from "node:crypto";
import { execute, one, q } from "./db";
import { buildTrackingDestination, extractTrackingParams, type TrackingParams } from "./ads-utils";
import type { PublicTrackingLink, TrackingEventRecord, TrackingLinkRecord } from "./ads-types";

const SLUG_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

function makeSlug(): string {
  const bytes = randomBytes(8);
  let slug = "";
  for (let index = 0; index < 8; index += 1) slug += SLUG_ALPHABET[bytes[index] % SLUG_ALPHABET.length];
  return slug;
}

export function trackingUrl(origin: string, slug: string): string {
  return origin.replace(/\/+$/, "") + "/t/" + slug;
}

export function toPublicLink(row: TrackingLinkRecord, origin = ""): PublicTrackingLink {
  return { ...row, url: trackingUrl(origin, row.slug) };
}

export async function listTrackingLinks(origin = ""): Promise<PublicTrackingLink[]> {
  const result = await q<TrackingLinkRecord>(
    "SELECT * FROM tracking_links ORDER BY created_at DESC"
  );
  return result.rows.map((row) => toPublicLink(row, origin));
}

export async function getTrackingLink(id: string): Promise<TrackingLinkRecord | null> {
  return one<TrackingLinkRecord>("SELECT * FROM tracking_links WHERE id = $1", [id]);
}

export async function getTrackingLinkBySlug(slug: string): Promise<TrackingLinkRecord | null> {
  return one<TrackingLinkRecord>("SELECT * FROM tracking_links WHERE slug = $1", [slug]);
}

function clean(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function validDestination(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export interface TrackingLinkInput {
  name?: unknown;
  destinationUrl?: unknown;
  utmSource?: unknown;
  utmMedium?: unknown;
  utmCampaign?: unknown;
  utmContent?: unknown;
  utmTerm?: unknown;
  metaCampaignId?: unknown;
  metaAdsetId?: unknown;
  metaAdId?: unknown;
  enabled?: unknown;
}

export async function createTrackingLink(
  input: TrackingLinkInput,
  origin = ""
): Promise<PublicTrackingLink> {
  const name = clean(input.name, 120);
  const destinationUrl = clean(input.destinationUrl, 1000);
  if (!name) throw new Error("Tracking link name is required.");
  if (!destinationUrl || !validDestination(destinationUrl)) {
    throw new Error("Destination URL must start with https:// or http://.");
  }
  let slug = makeSlug();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await getTrackingLinkBySlug(slug);
    if (!existing) break;
    slug = makeSlug();
  }
  const id = randomUUID();
  await execute(
    `INSERT INTO tracking_links
       (id, slug, name, destination_url, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
        meta_campaign_id, meta_adset_id, meta_ad_id, enabled)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      id,
      slug,
      name,
      destinationUrl,
      clean(input.utmSource, 100) || "meta",
      clean(input.utmMedium, 100) || "paid",
      clean(input.utmCampaign, 160) || null,
      clean(input.utmContent, 160) || null,
      clean(input.utmTerm, 160) || null,
      clean(input.metaCampaignId, 80) || null,
      clean(input.metaAdsetId, 80) || null,
      clean(input.metaAdId, 80) || null,
      input.enabled === false ? 0 : 1,
    ]
  );
  const created = (await getTrackingLink(id)) as TrackingLinkRecord;
  return toPublicLink(created, origin);
}

export async function updateTrackingLink(
  id: string,
  input: TrackingLinkInput,
  origin = ""
): Promise<PublicTrackingLink | null> {
  const current = await getTrackingLink(id);
  if (!current) return null;
  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (column: string, value: unknown): void => {
    params.push(value);
    sets.push(column + " = $" + params.length);
  };
  if (input.name !== undefined) {
    const name = clean(input.name, 120);
    if (!name) throw new Error("Tracking link name is required.");
    push("name", name);
  }
  if (input.destinationUrl !== undefined) {
    const destinationUrl = clean(input.destinationUrl, 1000);
    if (!destinationUrl || !validDestination(destinationUrl)) {
      throw new Error("Destination URL must start with https:// or http://.");
    }
    push("destination_url", destinationUrl);
  }
  const textFields: Array<[keyof TrackingLinkInput, string, number, string | null]> = [
    ["utmSource", "utm_source", 100, "meta"],
    ["utmMedium", "utm_medium", 100, "paid"],
    ["utmCampaign", "utm_campaign", 160, null],
    ["utmContent", "utm_content", 160, null],
    ["utmTerm", "utm_term", 160, null],
    ["metaCampaignId", "meta_campaign_id", 80, null],
    ["metaAdsetId", "meta_adset_id", 80, null],
    ["metaAdId", "meta_ad_id", 80, null],
  ];
  for (const [key, column, max, fallback] of textFields) {
    if (input[key] !== undefined) push(column, clean(input[key], max) || fallback);
  }
  if (input.enabled !== undefined) push("enabled", input.enabled ? 1 : 0);
  if (sets.length === 0) return toPublicLink(current, origin);
  params.push(id);
  await execute(
    `UPDATE tracking_links SET ${sets.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = $${params.length}`,
    params
  );
  const updated = (await getTrackingLink(id)) as TrackingLinkRecord;
  return toPublicLink(updated, origin);
}

export async function deleteTrackingLink(id: string): Promise<boolean> {
  const changed = await execute("DELETE FROM tracking_links WHERE id = $1", [id]);
  return changed > 0;
}

export async function listRecentTrackingEvents(limit = 40): Promise<TrackingEventRecord[]> {
  const result = await q<TrackingEventRecord>(
    "SELECT * FROM tracking_events ORDER BY created_at DESC LIMIT $1",
    [Math.max(1, Math.min(100, limit))]
  );
  return result.rows;
}

export async function insertTrackingEvent(args: {
  link: TrackingLinkRecord | null;
  slug: string | null;
  sessionId: string | null;
  eventType: string;
  destinationUrl?: string | null;
  landingUrl?: string | null;
  referrer?: string | null;
  utm: TrackingParams;
  ctwaClid?: string | null;
  leadId?: string | null;
  contactId?: string | null;
  metadata?: unknown;
  userAgent?: string | null;
}): Promise<string> {
  const id = randomUUID();
  await execute(
    `INSERT INTO tracking_events
       (id, link_id, slug, session_id, event_type, destination_url, landing_url, referrer,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term, fbclid, ctwa_clid,
        lead_id, contact_id, metadata, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
    [
      id,
      args.link?.id || null,
      args.slug,
      args.sessionId,
      args.eventType,
      args.destinationUrl || null,
      args.landingUrl || null,
      args.referrer ? args.referrer.slice(0, 1000) : null,
      args.utm.utm_source || null,
      args.utm.utm_medium || null,
      args.utm.utm_campaign || null,
      args.utm.utm_content || null,
      args.utm.utm_term || null,
      args.utm.fbclid || null,
      args.ctwaClid || null,
      args.leadId || null,
      args.contactId || null,
      JSON.stringify(args.metadata ?? {}),
      args.userAgent ? args.userAgent.slice(0, 400) : null,
    ]
  );
  return id;
}

export function linkDefaults(link: TrackingLinkRecord): TrackingParams {
  return {
    utm_source: link.utm_source,
    utm_medium: link.utm_medium,
    utm_campaign: link.utm_campaign,
    utm_content: link.utm_content,
    utm_term: link.utm_term,
    fbclid: null,
  };
}

export function mergedUtm(link: TrackingLinkRecord, incoming: TrackingParams): TrackingParams {
  const defaults = linkDefaults(link);
  return {
    utm_source: incoming.utm_source || defaults.utm_source,
    utm_medium: incoming.utm_medium || defaults.utm_medium,
    utm_campaign: incoming.utm_campaign || defaults.utm_campaign,
    utm_content: incoming.utm_content || defaults.utm_content,
    utm_term: incoming.utm_term || defaults.utm_term,
    fbclid: incoming.fbclid || null,
  };
}

/** Handles a public `/t/:slug` click and returns the tracked destination URL. */
export async function handleTrackingClick(
  slug: string,
  request: Request
): Promise<{ url: string; link: TrackingLinkRecord } | null> {
  const link = await getTrackingLinkBySlug(slug);
  if (!link || !link.enabled) return null;
  const sessionId = randomUUID().replace(/-/g, "").slice(0, 24);
  const incoming = extractTrackingParams(new URL(request.url).searchParams);
  const url = buildTrackingDestination(link.destination_url, linkDefaults(link), incoming, {
    slug: link.slug,
    sessionId,
  });
  const utm = mergedUtm(link, incoming);
  await insertTrackingEvent({
    link,
    slug: link.slug,
    sessionId,
    eventType: "CLICK",
    destinationUrl: link.destination_url,
    landingUrl: url,
    referrer: request.headers.get("referer"),
    utm,
    metadata: { incoming },
    userAgent: request.headers.get("user-agent"),
  });
  await execute(
    "UPDATE tracking_links SET clicks = clicks + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [link.id]
  );
  return { url, link };
}
