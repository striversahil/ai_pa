import { timingSafeEqual } from "node:crypto";
import { execute } from "./db";
import { ingestLead } from "./lead-ingest";
import {
  connectorSecret,
  getConnectorSource,
  parseConnectorConfig,
  saveConnectorConfig,
} from "./marketplaces";
import { marketplaceInfo } from "./marketplace-catalog";
import { parseMarketplaceLead } from "./marketplace-parsers";
import { ipMatchesAllowed } from "./marketplace-request";
import type { MarketplaceProvider, MarketplaceProviderInfo } from "./marketplace-types";
import type { LeadSourceRecord } from "./types";

export type PushAuth =
  | { ok: true; info: MarketplaceProviderInfo; source: LeadSourceRecord }
  | { ok: false; status: number; error: string };

function safeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function authenticateMarketplacePush(
  provider: MarketplaceProvider,
  secret: string,
  request: Request
): Promise<PushAuth> {
  const info = marketplaceInfo(provider);
  if (!info.push) return { ok: false, status: 404, error: "This source does not accept webhooks." };
  const source = await getConnectorSource(provider);
  if (!source) return { ok: false, status: 404, error: "Source not found." };
  const config = parseConnectorConfig(source);
  const expected = connectorSecret(config);
  if (!expected || !safeEqual(secret, expected)) {
    return { ok: false, status: 403, error: "Invalid webhook URL." };
  }
  if (!source.enabled) {
    return { ok: false, status: 403, error: "This source is disabled." };
  }
  const allowed = Array.isArray(config.allowedIps) ? config.allowedIps : [];
  if (allowed.length > 0) {
    const ip =
      request.headers.get("cf-connecting-ip") ||
      (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    if (!ip || !ipMatchesAllowed(ip, allowed)) {
      return { ok: false, status: 403, error: "Source IP is not on the allowlist." };
    }
  }
  return { ok: true, info, source };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function looksLikeLead(raw: Record<string, unknown>): boolean {
  return [
    "UNIQUE_QUERY_ID",
    "rfi_id",
    "RFI_ID",
    "mobile",
    "phone",
    "SENDER_MOBILE",
    "sender_mobile",
    "name",
    "senderName",
    "buyerName",
    "email",
  ].some((key) => raw[key] !== undefined && raw[key] !== null && raw[key] !== "");
}

export function normalizePushItems(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return [];
  if (isRecord(payload.RESPONSE)) {
    const inner = payload.RESPONSE;
    if (looksLikeLead(inner)) return [inner];
    if (Array.isArray(inner)) return inner.filter(isRecord);
    const nested = normalizePushItems(inner);
    if (nested.length > 0) return nested;
  }
  if (Array.isArray(payload.RESPONSE)) return payload.RESPONSE.filter(isRecord);
  for (const key of ["leads", "data", "records", "items", "results"]) {
    const value = payload[key];
    if (Array.isArray(value) && !looksLikeLead(payload)) return value.filter(isRecord);
  }
  if (isRecord(payload.lead) && !looksLikeLead(payload)) return [payload.lead];
  return [payload];
}

export interface PushSummary {
  received: number;
  created: number;
  duplicates: number;
  errors: string[];
}

export async function ingestMarketplacePush(
  provider: MarketplaceProvider,
  payload: unknown
): Promise<PushSummary> {
  const info = marketplaceInfo(provider);
  const items = normalizePushItems(payload);
  if (items.length === 0) {
    return { received: 0, created: 0, duplicates: 0, errors: [] };
  }
  const summary: PushSummary = { received: items.length, created: 0, duplicates: 0, errors: [] };
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    try {
      const lead = parseMarketplaceLead(provider, item);
      const result = await ingestLead({
        channel: info.channel,
        sourceId: info.sourceId,
        externalId: lead.externalId,
        title: lead.title,
        description: lead.description,
        contact: lead.contact,
        payload: lead.payload,
        occurredAt: lead.occurredAt,
      });
      if (result.created) summary.created += 1;
      else summary.duplicates += 1;
    } catch (error) {
      summary.errors.push(
        `Lead ${index + 1}: ${error instanceof Error ? error.message : "could not be ingested"}`
      );
    }
  }
  if (summary.created + summary.duplicates === 0) {
    throw new Error(summary.errors[0] || "Could not ingest the push payload.");
  }
  return summary;
}

export async function recordPushSuccess(
  provider: MarketplaceProvider,
  warning?: string | null
): Promise<void> {
  const source = await getConnectorSource(provider);
  if (!source) return;
  const config = parseConnectorConfig(source);
  config.pushFailureStartedAt = null;
  config.pushFailures = 0;
  config.lastPushAt = new Date().toISOString();
  await saveConnectorConfig(source.id, config);
  await execute(
    `UPDATE lead_sources
        SET last_synced_at = CURRENT_TIMESTAMP,
            last_error = $2,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [source.id, warning || null]
  );
}

/** Tracks failed authenticated pushes and disables the connector after 48h. */
export async function recordPushFailure(provider: MarketplaceProvider, message: string): Promise<void> {
  const source = await getConnectorSource(provider);
  if (!source) return;
  const config = parseConnectorConfig(source);
  const now = Date.now();
  const started = config.pushFailureStartedAt ? Date.parse(config.pushFailureStartedAt) : now;
  const startedAt = Number.isFinite(started) ? new Date(started).toISOString() : new Date(now).toISOString();
  const failures = Number(config.pushFailures || 0) + 1;
  config.pushFailureStartedAt = startedAt;
  config.pushFailures = failures;
  await saveConnectorConfig(source.id, config);
  const failingFor48h = now - Date.parse(startedAt) >= 48 * 60 * 60 * 1000;
  if (failingFor48h) {
    await execute(
      `UPDATE lead_sources
          SET enabled = 0,
              last_error = $2,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = $1`,
      [source.id, "Auto-disabled after 48 hours of failed push deliveries: " + message.slice(0, 300)]
    );
    return;
  }
  await execute("UPDATE lead_sources SET last_error = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [
    source.id,
    message.slice(0, 400),
  ]);
}
