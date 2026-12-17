import { randomBytes } from "node:crypto";
import { timingSafeEqual } from "node:crypto";
import { execute, one, q } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import { ingestLead } from "./lead-ingest";
import { ensureBuiltinSources, getLeadSource, listLeadSources } from "./lead-sources";
import { defaultOrigin } from "./marketplaces";
import { ipMatchesAllowed, parseAllowedIps } from "./marketplace-request";
import { leadDedupeHash } from "./lead-source-dedupe";
import {
  CUSTOM_SOURCE_PRESETS,
  normalizeCustomItems,
  normalizeLeadSourceMapping,
  parseCustomLead,
} from "./lead-source-utils";
import type {
  CustomSourceConfig,
  LeadSourceInput,
  PublicLeadSource,
} from "./lead-source-types";
import type { LeadSourceRecord } from "./types";

export const CUSTOM_SOURCE_PROVIDER = "custom";

interface PushAuthResult {
  ok: boolean;
  status: number;
  error?: string;
  source?: LeadSourceRecord;
  config?: CustomSourceConfig;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function customSourceConfig(source: LeadSourceRecord): CustomSourceConfig {
  const raw = source.config;
  if (!isRecord(raw)) return {};
  return { ...(raw as CustomSourceConfig) };
}

export function isCustomSource(source: LeadSourceRecord): boolean {
  return source.provider === CUSTOM_SOURCE_PROVIDER;
}

function generateSecret(): string {
  return randomBytes(24).toString("base64url");
}

function generateId(): string {
  return "src_" + randomBytes(8).toString("hex");
}

function presetMapping(preset: string): Record<string, string> {
  return { ...(CUSTOM_SOURCE_PRESETS.find((item) => item.id === preset)?.mapping || {}) };
}

function webhookUrl(id: string, secret: string, origin?: string | null): string {
  return defaultOrigin(origin) + "/api/webhooks/lead-sources/" + id + "/" + secret;
}

function toPublic(
  source: LeadSourceRecord,
  config: CustomSourceConfig,
  leadCount: number,
  origin?: string | null
): PublicLeadSource {
  const custom = isCustomSource(source);
  const secret = custom ? decryptSecret(config.secretEnc || null) : "";
  return {
    id: source.id,
    name: source.name,
    description: config.description || "",
    channel: source.channel,
    provider: source.provider,
    isCustom: custom,
    enabled: Boolean(source.enabled),
    archived: Boolean(config.archivedAt),
    webhookUrl: custom && secret && source.enabled ? webhookUrl(source.id, secret, origin) : null,
    preset: config.preset || "custom",
    mapping: config.mapping || {},
    allowedIps: Array.isArray(config.allowedIps) ? config.allowedIps : [],
    cors: Boolean(config.cors),
    dedupeWindowMinutes: Number.isFinite(Number(config.dedupeWindowMinutes))
      ? Number(config.dedupeWindowMinutes)
      : 10,
    leadCount,
    lastReceivedAt: source.last_synced_at || config.lastPushAt || null,
    lastError: source.last_error || null,
    createdAt: source.created_at,
    updatedAt: source.updated_at,
  };
}

export async function getCustomSource(id: string): Promise<LeadSourceRecord | null> {
  const source = await one<LeadSourceRecord>("SELECT * FROM lead_sources WHERE id = $1", [id]);
  return source && isCustomSource(source) ? source : null;
}

export async function listPublicLeadSources(origin?: string | null): Promise<PublicLeadSource[]> {
  await ensureBuiltinSources();
  const [sources, counts] = await Promise.all([
    listLeadSources(),
    q<{ source_id: string; count: number }>(
      "SELECT source_id, COUNT(*) AS count FROM leads WHERE source_id IS NOT NULL GROUP BY source_id"
    ),
  ]);
  const countMap = new Map(counts.rows.map((row) => [row.source_id, Number(row.count) || 0]));
  return sources.map((source) =>
    toPublic(source, customSourceConfig(source), countMap.get(source.id) || 0, origin)
  );
}

export async function getPublicLeadSource(id: string, origin?: string | null): Promise<PublicLeadSource | null> {
  const source = await getCustomSource(id);
  if (!source) return null;
  const count = await one<{ count: number }>(
    "SELECT COUNT(*) AS count FROM leads WHERE source_id = $1",
    [source.id]
  );
  return toPublic(source, customSourceConfig(source), Number(count?.count || 0), origin);
}

function applyInput(config: CustomSourceConfig, input: LeadSourceInput): CustomSourceConfig {
  const next: CustomSourceConfig = { ...config };
  if (input.description !== undefined) next.description = String(input.description).trim().slice(0, 240);
  if (input.preset !== undefined) {
    const preset = String(input.preset).trim();
    if (!CUSTOM_SOURCE_PRESETS.some((item) => item.id === preset)) throw new Error("Unknown form preset.");
    next.preset = preset;
    if (!input.mapping) next.mapping = presetMapping(preset);
  }
  if (input.mapping !== undefined) {
    next.mapping = { ...presetMapping(next.preset || "custom"), ...normalizeLeadSourceMapping(input.mapping) };
  }
  if (input.allowedIps !== undefined) {
    const parsed = parseAllowedIps(input.allowedIps);
    if (parsed.invalid.length > 0) throw new Error("Invalid IP allowlist entry: " + parsed.invalid[0]);
    next.allowedIps = parsed.entries;
  }
  if (input.cors !== undefined) next.cors = Boolean(input.cors);
  if (input.dedupeWindowMinutes !== undefined) {
    const value = Number(input.dedupeWindowMinutes);
    if (!Number.isFinite(value)) throw new Error("Duplicate window must be a number of minutes.");
    next.dedupeWindowMinutes = Math.max(0, Math.min(1440, Math.round(value)));
  }
  return next;
}

export async function createCustomSource(
  input: LeadSourceInput,
  origin?: string | null
): Promise<PublicLeadSource> {
  const name = String(input.name || "").trim().slice(0, 120);
  if (!name) throw new Error("Give the lead source a name, for example “Pricing page form”.");
  const id = generateId();
  const config = applyInput(
    { secretEnc: encryptSecret(generateSecret()), preset: "custom", dedupeWindowMinutes: 10, allowedIps: [] },
    input
  );
  await execute(
    `INSERT INTO lead_sources (id, channel, provider, name, enabled, config)
     VALUES ($1,'WEB',$2,$3,1,$4)`,
    [id, CUSTOM_SOURCE_PROVIDER, name, config]
  );
  const source = (await getLeadSource(id)) as LeadSourceRecord;
  return toPublic(source, config, 0, origin);
}

export async function updateCustomSource(
  id: string,
  input: LeadSourceInput,
  origin?: string | null
): Promise<PublicLeadSource> {
  const source = await getCustomSource(id);
  if (!source) throw new Error("Lead source not found.");
  const config = applyInput(customSourceConfig(source), input);
  const name =
    input.name !== undefined ? String(input.name).trim().slice(0, 120) || source.name : source.name;
  if (input.enabled !== undefined) {
    config.archivedAt = input.enabled ? null : config.archivedAt || new Date().toISOString();
  }
  await execute(
    `UPDATE lead_sources
        SET name = $2,
            enabled = $3,
            config = $4,
            last_error = CASE WHEN $3 = 1 THEN NULL ELSE last_error END,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [id, name, input.enabled === undefined ? (source.enabled ? 1 : 0) : input.enabled ? 1 : 0, config]
  );
  const fresh = (await getLeadSource(id)) as LeadSourceRecord;
  return getPublicLeadSource(fresh.id, origin) as Promise<PublicLeadSource>;
}

export async function rotateCustomSourceSecret(
  id: string,
  origin?: string | null
): Promise<PublicLeadSource> {
  const source = await getCustomSource(id);
  if (!source) throw new Error("Lead source not found.");
  const config = customSourceConfig(source);
  config.secretEnc = encryptSecret(generateSecret());
  await execute("UPDATE lead_sources SET config = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [
    id,
    config,
  ]);
  return getPublicLeadSource(id, origin) as Promise<PublicLeadSource>;
}

export async function deleteCustomSource(id: string): Promise<{ deleted: boolean; archived: boolean }> {
  const source = await getCustomSource(id);
  if (!source) throw new Error("Lead source not found.");
  const count = await one<{ count: number }>("SELECT COUNT(*) AS count FROM leads WHERE source_id = $1", [id]);
  if (Number(count?.count || 0) > 0) {
    const config = customSourceConfig(source);
    config.archivedAt = new Date().toISOString();
    await execute(
      "UPDATE lead_sources SET enabled = 0, config = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [id, config]
    );
    return { deleted: false, archived: true };
  }
  await execute("DELETE FROM lead_sources WHERE id = $1", [id]);
  return { deleted: true, archived: false };
}

export async function authenticateCustomPush(
  id: string,
  secret: string,
  request: Request
): Promise<PushAuthResult> {
  const source = await getCustomSource(id);
  if (!source) return { ok: false, status: 404, error: "Unknown lead source." };
  const config = customSourceConfig(source);
  const expected = decryptSecret(config.secretEnc || null);
  if (!expected || !secret) return { ok: false, status: 403, error: "Invalid webhook URL." };
  const left = Buffer.from(secret);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { ok: false, status: 403, error: "Invalid webhook URL." };
  }
  if (!source.enabled) return { ok: false, status: 410, error: "This lead source is disabled." };
  const allowed = Array.isArray(config.allowedIps) ? config.allowedIps : [];
  if (allowed.length > 0) {
    const ip =
      request.headers.get("cf-connecting-ip") ||
      (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    if (!ip || !ipMatchesAllowed(ip, allowed)) {
      return { ok: false, status: 403, error: "Source IP is not on the allowlist." };
    }
  }
  return { ok: true, status: 200, source, config };
}

export interface CustomPushSummary {
  received: number;
  created: number;
  duplicates: number;
  errors: string[];
}

export async function ingestCustomPush(
  source: LeadSourceRecord,
  payload: unknown
): Promise<CustomPushSummary> {
  const config = customSourceConfig(source);
  const mapping = config.mapping || {};
  const items = normalizeCustomItems(payload);
  if (items.length === 0) {
    return { received: 0, created: 0, duplicates: 0, errors: ["No lead fields were found in the payload."] };
  }
  const window = Number.isFinite(Number(config.dedupeWindowMinutes))
    ? Number(config.dedupeWindowMinutes)
    : 10;
  const summary: CustomPushSummary = { received: items.length, created: 0, duplicates: 0, errors: [] };

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    try {
      const parsed = parseCustomLead(item, mapping);
      const hash = leadDedupeHash(source.id, item, mapping);
      if (window > 0) {
        const existing = await one<{ id: string }>(
          `SELECT id FROM leads
            WHERE source_id = $1
              AND json_extract(payload, '$.dedupe_hash') = $2
              AND datetime(created_at) >= datetime('now', '-' || $3 || ' minutes')
            LIMIT 1`,
          [source.id, hash, window]
        );
        if (existing) {
          summary.duplicates += 1;
          continue;
        }
      }
      const result = await ingestLead({
        channel: "WEB",
        sourceId: source.id,
        externalId: parsed.externalId,
        title: parsed.title,
        description: parsed.description || null,
        contact: parsed.contact,
        payload: { ...parsed.payload, dedupe_hash: hash, source_name: source.name },
        occurredAt: parsed.occurredAt,
        actor: "webhook",
      });
      if (result.created) summary.created += 1;
      else summary.duplicates += 1;
    } catch (error) {
      summary.errors.push(
        "Lead " + (index + 1) + ": " + (error instanceof Error ? error.message : "could not be ingested")
      );
    }
  }
  if (summary.created + summary.duplicates === 0) {
    throw new Error(summary.errors[0] || "Could not ingest the webhook payload.");
  }
  return summary;
}

export async function recordCustomPushSuccess(sourceId: string, warning?: string | null): Promise<void> {
  const source = await getCustomSource(sourceId);
  if (!source) return;
  const config = customSourceConfig(source);
  config.pushFailures = 0;
  config.lastPushAt = new Date().toISOString();
  await execute(
    `UPDATE lead_sources
        SET config = $2,
            last_synced_at = CURRENT_TIMESTAMP,
            last_error = $3,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [sourceId, config, warning || null]
  );
}

export async function recordCustomPushFailure(sourceId: string, message: string): Promise<void> {
  const source = await getCustomSource(sourceId);
  if (!source) return;
  const config = customSourceConfig(source);
  config.pushFailures = Number(config.pushFailures || 0) + 1;
  await execute("UPDATE lead_sources SET config = $2, last_error = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1", [
    sourceId,
    config,
    message.slice(0, 400),
  ]);
}
