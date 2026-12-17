import { randomBytes } from "node:crypto";
import { execute, one, q } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import { envValue } from "./env";
import { ensureBuiltinSources } from "./lead-sources";
import { MARKETPLACE_PROVIDERS, marketplaceInfo } from "./marketplace-catalog";
import { parseAllowedIps } from "./marketplace-request";
import type {
  MarketplaceProvider,
  PublicConnector,
  PublicConnectorField,
} from "./marketplace-types";
import type { LeadSourceRecord } from "./types";

export interface StoredConnectorConfig {
  secretEnc?: string | null;
  allowedIps?: string[];
  pollEnabled?: boolean;
  everyMinutes?: number;
  backfillDays?: number;
  credentialsEnc?: string | null;
  pullAttemptAt?: string | null;
  pullCursor?: string | null;
  pushFailureStartedAt?: string | null;
  pushFailures?: number;
  lastPushAt?: string | null;
}

export function defaultOrigin(origin?: string | null): string {
  const clean = (origin || "").trim().replace(/\/+$/, "");
  return clean || (envValue("APP_URL") || "").replace(/\/+$/, "") || "https://ap-flow.connect-bui2.workers.dev";
}

export function parseConnectorConfig(source: LeadSourceRecord): StoredConnectorConfig {
  const raw = source.config;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return { ...(raw as StoredConnectorConfig) };
}

export async function saveConnectorConfig(
  sourceId: string,
  config: StoredConnectorConfig
): Promise<void> {
  await execute(
    "UPDATE lead_sources SET config = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [sourceId, JSON.stringify(config)]
  );
}

export function connectorSecret(config: StoredConnectorConfig): string {
  return decryptSecret(config.secretEnc || null);
}

export function connectorCredentials(config: StoredConnectorConfig): Record<string, string> {
  const decrypted = decryptSecret(config.credentialsEnc || null);
  if (!decrypted) return {};
  try {
    const parsed = JSON.parse(decrypted) as Record<string, unknown>;
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") clean[key] = value;
    }
    return clean;
  } catch {
    return {};
  }
}

export function generateConnectorSecret(): string {
  return randomBytes(24).toString("base64url");
}

export async function getConnectorSource(provider: MarketplaceProvider): Promise<LeadSourceRecord | null> {
  await ensureBuiltinSources();
  const info = marketplaceInfo(provider);
  return one<LeadSourceRecord>("SELECT * FROM lead_sources WHERE id = $1", [info.sourceId]);
}

async function ensureSecretFor(source: LeadSourceRecord, provider: MarketplaceProvider): Promise<{
  source: LeadSourceRecord;
  config: StoredConnectorConfig;
}> {
  const info = marketplaceInfo(provider);
  const config = parseConnectorConfig(source);
  if (!info.push || connectorSecret(config)) return { source, config };
  config.secretEnc = encryptSecret(generateConnectorSecret());
  await saveConnectorConfig(source.id, config);
  const fresh = (await one<LeadSourceRecord>("SELECT * FROM lead_sources WHERE id = $1", [source.id])) || source;
  return { source: fresh, config };
}

export function webhookUrlFor(provider: MarketplaceProvider, secret: string, origin?: string | null): string {
  return `${defaultOrigin(origin)}/api/webhooks/marketplaces/${provider}/${secret}`;
}

export function buildPublicConnector(
  provider: MarketplaceProvider,
  source: LeadSourceRecord,
  origin?: string | null
): PublicConnector {
  const info = marketplaceInfo(provider);
  const config = parseConnectorConfig(source);
  const creds = connectorCredentials(config);
  const fields: PublicConnectorField[] = (info.pull?.fields || []).map((field) => ({
    ...field,
    hasValue: Boolean(creds[field.key]),
    value: field.secret ? "" : creds[field.key] || "",
  }));
  const secret = connectorSecret(config);
  const minMinutes = info.pull?.minMinutes || 5;
  const configured = Number(config.everyMinutes || info.pull?.defaultEveryMinutes || minMinutes);
  return {
    id: source.id,
    provider,
    sourceId: source.id,
    channel: info.channel,
    name: info.name,
    description: info.description,
    enabled: Boolean(source.enabled),
    modes: info.modes,
    approvalGated: Boolean(info.approvalGated),
    notes: info.notes,
    webhookUrl: info.push && secret ? webhookUrlFor(provider, secret, origin) : null,
    allowedIps: Array.isArray(config.allowedIps) ? config.allowedIps : [],
    pull: info.pull
      ? {
          fields,
          pollEnabled: config.pollEnabled !== false,
          everyMinutes: Math.max(minMinutes, Math.min(1440, Math.round(configured))),
          minMinutes,
          backfillDays: Math.max(1, Math.min(info.pull.historyDays || 365, Number(config.backfillDays || 1))),
          historyDays: info.pull.historyDays || 365,
          lastAttemptAt: config.pullAttemptAt || null,
        }
      : null,
    lastSyncedAt: source.last_synced_at || null,
    lastError: source.last_error || null,
    updatedAt: source.updated_at,
  };
}

export async function listMarketplaceConnectors(origin?: string | null): Promise<PublicConnector[]> {
  await ensureBuiltinSources();
  const ids = MARKETPLACE_PROVIDERS.map((item) => item.sourceId);
  const result = await q<LeadSourceRecord>(
    `SELECT * FROM lead_sources WHERE id IN (${ids.map((_, index) => "$" + (index + 1)).join(",")})`,
    ids
  );
  const byId = new Map(result.rows.map((row) => [row.id, row]));
  const out: PublicConnector[] = [];
  for (const info of MARKETPLACE_PROVIDERS) {
    let source = byId.get(info.sourceId);
    if (!source) continue;
    if (info.push) {
      const ensured = await ensureSecretFor(source, info.id);
      source = ensured.source;
    }
    out.push(buildPublicConnector(info.id, source, origin));
  }
  return out;
}

export interface ConnectorInput {
  enabled?: boolean;
  allowedIps?: string | string[];
  credentials?: Record<string, string>;
  pollEnabled?: boolean;
  everyMinutes?: number;
  backfillDays?: number;
  rotateSecret?: boolean;
}

export async function saveMarketplaceConnector(
  provider: MarketplaceProvider,
  input: ConnectorInput,
  origin?: string | null
): Promise<PublicConnector> {
  const info = marketplaceInfo(provider);
  const source = await getConnectorSource(provider);
  if (!source) throw new Error("Lead source not found.");
  const config = parseConnectorConfig(source);

  if (input.allowedIps !== undefined) {
    const parsed = parseAllowedIps(input.allowedIps);
    if (parsed.invalid.length > 0) {
      throw new Error("Invalid IP allowlist entry: " + parsed.invalid[0]);
    }
    config.allowedIps = parsed.entries;
  }

  if (input.rotateSecret && info.push) {
    config.secretEnc = encryptSecret(generateConnectorSecret());
  }

  let creds = connectorCredentials(config);
  let credsChanged = false;
  if (info.pull && input.credentials) {
    const next = { ...creds };
    for (const field of info.pull.fields) {
      const submitted = input.credentials[field.key];
      if (typeof submitted === "string" && submitted.trim()) {
        next[field.key] = submitted.trim();
        credsChanged = true;
      }
    }
    if (credsChanged) {
      creds = next;
      config.credentialsEnc = encryptSecret(JSON.stringify(next));
    }
  }

  if (info.pull) {
    if (input.pollEnabled !== undefined) {
      config.pollEnabled = Boolean(input.pollEnabled);
    }
    if (input.everyMinutes !== undefined) {
      const value = Number(input.everyMinutes);
      if (!Number.isFinite(value)) throw new Error("Poll interval must be a number.");
      config.everyMinutes = Math.max(info.pull.minMinutes, Math.min(1440, Math.round(value)));
    }
    if (input.backfillDays !== undefined) {
      const value = Number(input.backfillDays);
      if (!Number.isFinite(value) || value < 1) throw new Error("Backfill days must be at least 1.");
      const cap = info.pull.historyDays || 365;
      const days = Math.max(1, Math.min(cap, Math.round(value)));
      if (Number(config.backfillDays || 0) !== days || credsChanged || !config.pullCursor) {
        config.pullCursor = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      }
      config.backfillDays = days;
    }
  }

  const nextEnabled = input.enabled === undefined ? Boolean(source.enabled) : Boolean(input.enabled);
  if (nextEnabled && info.pull) {
    const missing = info.pull.fields.filter((field) => field.required && !creds[field.key]);
    const pushCapable = info.modes.includes("PUSH");
    if (missing.length > 0 && !pushCapable) {
      throw new Error("Fill " + missing.map((field) => field.label).join(", ") + " before enabling " + info.name + ".");
    }
  }

  if (nextEnabled && info.push && !connectorSecret(config)) {
    config.secretEnc = encryptSecret(generateConnectorSecret());
  }

  await saveConnectorConfig(source.id, config);
  const clearError = nextEnabled || credsChanged || input.rotateSecret;
  await execute(
    `UPDATE lead_sources
        SET enabled = $2,
            last_error = CASE WHEN $3 = 1 THEN NULL ELSE last_error END,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [source.id, nextEnabled ? 1 : 0, clearError ? 1 : 0]
  );
  const fresh = (await getConnectorSource(provider)) as LeadSourceRecord;
  return buildPublicConnector(provider, fresh, origin);
}
