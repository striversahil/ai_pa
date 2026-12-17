import { execute } from "./db";
import { withJobLock } from "./job-locks";
import { ingestLead } from "./lead-ingest";
import { ensureBuiltinSources } from "./lead-sources";
import { MARKETPLACE_PROVIDERS, marketplaceInfo } from "./marketplace-catalog";
import { extractListingRows, parseMarketplaceLead, readPullError } from "./marketplace-parsers";
import { buildPullUrl, computePullWindow } from "./marketplace-request";
import {
  connectorCredentials,
  getConnectorSource,
  parseConnectorConfig,
  saveConnectorConfig,
  type StoredConnectorConfig,
} from "./marketplaces";
import type { MarketplaceProvider } from "./marketplace-types";
import type { LeadSourceRecord } from "./types";

export interface PullResult {
  provider: MarketplaceProvider;
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  retryAt?: string;
  received: number;
  created: number;
  duplicates: number;
  errors: string[];
  window?: { start: string; end: string };
}

function skip(provider: MarketplaceProvider, reason: string, retryAt?: string): PullResult {
  return { provider, ok: false, skipped: true, reason, retryAt, received: 0, created: 0, duplicates: 0, errors: [] };
}

function failed(provider: MarketplaceProvider, message: string, window?: PullResult["window"]): PullResult {
  return { provider, ok: false, reason: message, received: 0, created: 0, duplicates: 0, errors: [message], window };
}

function formatWindow(window: { start: Date; end: Date }): PullResult["window"] {
  return { start: window.start.toISOString(), end: window.end.toISOString() };
}

async function fetchPullJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "ap-flow-marketplace-sync/1.0" },
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Provider returned HTTP ${response.status}: ${text.slice(0, 180)}`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Provider returned a non-JSON response: " + text.slice(0, 160));
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pull request failed";
    throw new Error(/abort/i.test(message) ? "Pull request timed out after 20s." : message);
  } finally {
    clearTimeout(timer);
  }
}

function missingCredentials(source: LeadSourceRecord, provider: MarketplaceProvider): string[] {
  const info = marketplaceInfo(provider);
  const creds = connectorCredentials(parseConnectorConfig(source));
  return (info.pull?.fields || [])
    .filter((field) => field.required && !creds[field.key])
    .map((field) => field.label);
}

async function recordPullAttempt(provider: MarketplaceProvider, sourceId: string, config: StoredConnectorConfig, attemptAt: string) {
  config.pullAttemptAt = attemptAt;
  await saveConnectorConfig(sourceId, config);
}

async function recordPullFailure(sourceId: string, message: string): Promise<void> {
  await execute(
    "UPDATE lead_sources SET last_error = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [sourceId, message.slice(0, 400)]
  );
}

async function recordPullSuccess(sourceId: string, warning: string | null): Promise<void> {
  await execute(
    `UPDATE lead_sources
        SET last_synced_at = CURRENT_TIMESTAMP,
            last_error = $2,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [sourceId, warning]
  );
}

export async function pullConnector(
  provider: MarketplaceProvider,
  options: { manual?: boolean; now?: Date } = {}
): Promise<PullResult> {
  const info = marketplaceInfo(provider);
  if (!info.pull) return skip(provider, info.name + " does not support pull sync.");
  const infoPull = info.pull;

  const locked = await withJobLock("marketplace:pull:" + provider, 90, async (): Promise<PullResult> => {
    await ensureBuiltinSources();
    const source = await getConnectorSource(provider);
    if (!source) return skip(provider, "Lead source not found.");
    if (!source.enabled) return skip(provider, info.name + " is disabled.");
    const config = parseConnectorConfig(source);
    if (!options.manual && config.pollEnabled === false) return skip(provider, "Scheduled polling is off.");

    const creds = connectorCredentials(config);
    const missing = infoPull.fields.filter((field) => field.required && !creds[field.key]);
    if (missing.length > 0) {
      return skip(provider, "Add " + missing.map((field) => field.label).join(", ") + " to enable " + info.name + " sync.");
    }

    const now = options.now || new Date();
    const lastAttemptMs = config.pullAttemptAt ? Date.parse(config.pullAttemptAt) : NaN;
    const minMs = Math.max(1, infoPull.minMinutes) * 60_000;
    if (Number.isFinite(lastAttemptMs) && now.getTime() - lastAttemptMs < minMs) {
      const retryAt = new Date(lastAttemptMs + minMs).toISOString();
      return skip(provider, info.name + " allows one pull every " + infoPull.minMinutes + " minutes.", retryAt);
    }
    if (!options.manual) {
      const everyMs = Math.max(infoPull.minMinutes, Number(config.everyMinutes || infoPull.defaultEveryMinutes)) * 60_000;
      if (Number.isFinite(lastAttemptMs) && now.getTime() - lastAttemptMs < everyMs) {
        return skip(provider, "Next scheduled pull is later.", new Date(lastAttemptMs + everyMs).toISOString());
      }
    }

    const window = computePullWindow({
      now,
      cursor: config.pullCursor,
      lastSyncedAt: source.last_synced_at,
      backfillDays: config.backfillDays ?? 1,
      maxWindowDays: infoPull.maxWindowDays,
      overlapMinutes: 5,
    });
    if (!window) return failed(provider, "Could not calculate a pull window.");
    const url = buildPullUrl(provider, creds, window);
    if (!url) return failed(provider, "No pull endpoint is defined for " + info.name + ".");
    const displayWindow = formatWindow(window);

    const attemptAt = now.toISOString();
    await recordPullAttempt(provider, source.id, config, attemptAt);

    let payload: unknown;
    try {
      payload = await fetchPullJson(url);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Pull request failed";
      await recordPullFailure(source.id, message);
      return failed(provider, message, displayWindow);
    }

    const providerError = readPullError(payload);
    if (providerError) {
      await recordPullFailure(source.id, providerError);
      return failed(provider, providerError, displayWindow);
    }

    const rows = extractListingRows(payload);
    const summary = { received: rows.length, created: 0, duplicates: 0, errors: [] as string[] };
    for (let index = 0; index < rows.length; index += 1) {
      try {
        const lead = parseMarketplaceLead(provider, rows[index]);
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
          `Row ${index + 1}: ${error instanceof Error ? error.message : "could not be ingested"}`
        );
      }
    }

    config.pullCursor = window.cursorAfter.toISOString();
    config.pullAttemptAt = attemptAt;
    await saveConnectorConfig(source.id, config);
    const warning = summary.errors.length > 0 ? summary.errors.slice(0, 3).join("; ") : null;
    await recordPullSuccess(source.id, warning);

    return {
      provider,
      ok: true,
      received: summary.received,
      created: summary.created,
      duplicates: summary.duplicates,
      errors: summary.errors,
      window: displayWindow,
    };
  });

  return (
    locked || skip(provider, "A sync for " + info.name + " is already running.")
  );
}

/** Cron entry point: polls every enabled connector whose interval is due. */
export async function pollDueMarketplaces(now = new Date()): Promise<PullResult[]> {
  await ensureBuiltinSources();
  const results: PullResult[] = [];
  for (const info of MARKETPLACE_PROVIDERS) {
    if (!info.pull) continue;
    try {
      const source = await getConnectorSource(info.id);
      if (!source || !source.enabled) continue;
      const config = parseConnectorConfig(source);
      if (config.pollEnabled === false) continue;
      if (missingCredentials(source, info.id).length > 0) continue;
      const lastAttemptMs = config.pullAttemptAt ? Date.parse(config.pullAttemptAt) : NaN;
      const everyMinutes = Math.max(
        info.pull.minMinutes,
        Number(config.everyMinutes || info.pull.defaultEveryMinutes)
      );
      if (Number.isFinite(lastAttemptMs) && now.getTime() - lastAttemptMs < everyMinutes * 60_000) continue;
      const result = await pullConnector(info.id, { now });
      if (!result.skipped) results.push(result);
    } catch (error) {
      results.push(failed(info.id, error instanceof Error ? error.message : "Marketplace poll failed"));
    }
  }
  return results;
}
