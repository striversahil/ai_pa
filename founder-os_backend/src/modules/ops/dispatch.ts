// modules/ops/dispatch.ts — the log dispatcher (Phase 3: rule engine wired in).
//
// The fast path (§5): `commit()` writes the core_log row in the same D1 batch as
// the business write, then calls dispatchOps(rows) inside waitUntil. The rows are
// already durable, so this is a REACTION, never part of the write's success.
//
// For every declared-envelope row the dispatcher:
//   1. CLAIMS it  — one idempotent `hlp_log_delivery` row on (consumer, eventId).
//   2. EVALUATES the coverage rules for its eventType, first-match-wins (§6.3).
//   3. APPLIES the matched action set (ignore / explicit-recipient notify).
//   4. FINISHES the claim with the matched ruleId + resolution.
// Rows no rule matched (and whose eventType is triage-eligible) are folded into
// `hlp_resolution_queue` so the console can classify the category once (§12.1).
//
// Claim-and-finish is the lease pattern (§6.5): a crash between them leaves a
// `claimed` row whose lease expires, and the cron drain reclaims it. Outcomes are
// therefore AT-LEAST-ONCE; the delivery row is the guard, not a promise of
// exactly-once delivery of a notification.
//
// Also exposes the durable cursor helpers the cron drain arm uses: core_log has
// no sequence column, so the cursor is the monotonic `rowid`.
import { logger } from '../../shared/logger';
import { previewOf, redactChanges, safeParse, type OpsEntry } from './entry';
import { isTriageEligible, loadRulesForEventType, matchRules, type Rule } from './rules';
import { applyRuleActions } from './outcomes';
import { routeOps } from '../workflows/ops';
import { enqueueUnmatched } from './queue';
import { broadcastToEnv } from './live';

export const OPS_CONSUMER = 'ops-dispatch';
const MAX_ATTEMPTS = 3;
const LEASE_MS = 120_000;

export type { OpsEntry };
export { previewOf, redactChanges };

export interface DispatchSummary {
  observed: number;
  skipped: number;
  errors: number;
  queued: number;
  notified: number;
  tasks: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

/** The delivery key is the LEDGER ROW ID (uniform for inline, drain and backfill). */
function deliveryKey(e: OpsEntry): string {
  return String(e.id || e.eventId || '').trim();
}

/** Claim one row. True = this call owns the work; false = already handled. */
async function claim(env: any, key: string, logRowid: number | null): Promise<boolean> {
  const db = env?.DB;
  if (!db?.prepare) return false;
  const leaseUntil = new Date(Date.now() + LEASE_MS).toISOString();
  const res: any = await db
    .prepare(
      `INSERT INTO hlp_log_delivery (consumer, eventId, logRowid, status, leaseUntil, attempts, resolvedAt)
       VALUES (?,?,?,'claimed',?,1,?)
       ON CONFLICT(consumer, eventId) DO NOTHING`,
    )
    .bind(OPS_CONSUMER, key, logRowid, leaseUntil, nowIso())
    .run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

async function finish(env: any, key: string, ruleId: string | null, resolution: string): Promise<void> {
  const db = env?.DB;
  if (!db?.prepare) return;
  await db
    .prepare(
      `UPDATE hlp_log_delivery SET status = 'done', ruleId = ?, resolution = ?, resolvedAt = ?
        WHERE consumer = ? AND eventId = ?`,
    )
    .bind(ruleId, resolution, nowIso(), OPS_CONSUMER, key)
    .run();
}

async function fail(env: any, key: string, err: unknown): Promise<void> {
  const db = env?.DB;
  if (!db?.prepare) return;
  const message = String((err as any)?.message ?? err ?? 'dispatch failed').slice(0, 500);
  try {
    await db
      .prepare(`UPDATE hlp_log_delivery SET status = 'failed', resolvedAt = ? WHERE consumer = ? AND eventId = ?`)
      .bind(nowIso(), OPS_CONSUMER, key)
      .run();
    await db
      .prepare(`INSERT INTO hlp_log_failure (id, consumer, eventId, error, attempts, at) VALUES (?,?,?,?,?,?)`)
      .bind(`${OPS_CONSUMER}:${key}`, OPS_CONSUMER, key, message, MAX_ATTEMPTS, nowIso())
      .run();
  } catch {
    /* the DLQ is a sidecar: a failure to record it must not throw */
  }
}

/**
 * React to the exact core_log rows just written. Idempotent on
 * (consumer, eventId). Never throws — a dispatcher failure must not fail the
 * committed write.
 */
export async function dispatchOps(env: any, entries: OpsEntry[]): Promise<DispatchSummary> {
  const db = env?.DB;
  const summary: DispatchSummary = { observed: 0, skipped: 0, errors: 0, queued: 0, notified: 0, tasks: 0 };
  if (!db || typeof db.prepare !== 'function') return summary;

  const rulesCache = new Map<string, Rule[]>();
  for (const e of entries ?? []) {
    const key = deliveryKey(e);
    const eventType = String(e.eventType || '').trim();
    // Observations are read directly from the ledger, never dispatched as actions.
    if (e.domain === 'database' || e.domain === 'api-access') {
      summary.skipped++;
      continue;
    }
    if (!key || !eventType) {
      summary.skipped++;
      continue;
    }
    try {
      if (!(await claim(env, key, e._rowid ?? null))) {
        summary.skipped++;
        continue;
      }
      let rules = rulesCache.get(eventType);
      if (!rules) {
        rules = await loadRulesForEventType(db, eventType);
        rulesCache.set(eventType, rules);
      }
      const record = {
        id: key,
        eventType,
        domain: e.domain,
        source: e.source,
        entityType: e.entityType,
        entityId: e.entityId,
        actorId: e.actorId,
        changes: e.changes ?? {},
        payload: e.changes ?? {},
      };
      const matched = await routeOps(db,rules,record,matchRules(rules, record));
      if (matched.length) {
        const outcome = await applyRuleActions(env, record, matched);
        await finish(env, key, outcome.ruleId, outcome.resolution);
        summary.notified += outcome.notified;
        summary.tasks += outcome.created;
      } else {
        if (isTriageEligible(eventType)) {
          await enqueueUnmatched(env, { ...e, eventId: key });
          summary.queued++;
        }
        await finish(env, key, null, 'unmatched');
      }
      summary.observed++;
    } catch (err: any) {
      summary.errors++;
      try {
        logger.warn({ err: err?.message, eventType }, 'ops dispatch row failed');
      } catch {
        /* never throw */
      }
      await fail(env, key, err);
    }
  }
  // Live queue count for the console (§12.1) — a bare number, never a payload.
  if (summary.queued > 0) broadcastToEnv(env, 'ops.queue', { queued: summary.queued });
  return summary;
}

// ── Durable cursor (monotonic `rowid`; core_log has no sequence column) ─────

export async function readCursor(env: any, consumer = OPS_CONSUMER): Promise<number> {
  const db = env?.DB;
  if (!db?.prepare) return 0;
  try {
    const row: any = await db
      .prepare(`SELECT lastRowid FROM hlp_log_consumer WHERE consumer = ?`)
      .bind(consumer)
      .first();
    return Number(row?.lastRowid ?? 0) || 0;
  } catch {
    return 0;
  }
}

/** Advance the cursor monotonically — MAX() so an out-of-order drain never rewinds. */
export async function setCursor(env: any, lastRowid: number, consumer = OPS_CONSUMER): Promise<void> {
  const db = env?.DB;
  if (!db?.prepare) return;
  const at = nowIso();
  await db
    .prepare(
      `INSERT INTO hlp_log_consumer (consumer, lastRowid, updatedAt) VALUES (?, ?, ?)
       ON CONFLICT(consumer) DO UPDATE SET
         lastRowid = MAX(hlp_log_consumer.lastRowid, excluded.lastRowid),
         updatedAt = excluded.updatedAt`,
    )
    .bind(consumer, Math.max(0, Math.floor(Number(lastRowid) || 0)), at)
    .run();
}

/** Rows strictly after the cursor, oldest first (keyset scan — never a full poll). */
export async function listAfterCursor(env: any, afterRowid: number, limit = 100): Promise<OpsEntry[]> {
  const db = env?.DB;
  if (!db?.prepare) return [];
  const take = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const res: any = await db
    .prepare(
      `SELECT rowid AS _rowid, id, eventId, eventType, domain, entityType, entityId,
              source, actorId, changesJson, createdAt
         FROM core_log
        WHERE rowid > ? AND domain NOT IN ('database','api-access')
        ORDER BY rowid ASC
        LIMIT ?`,
    )
    .bind(Math.max(0, Number(afterRowid) || 0), take)
    .all();
  return ((res?.results ?? []) as any[]).map((r) => ({
    id: String(r.id ?? ''),
    eventId: r.eventId == null ? null : String(r.eventId),
    eventType: String(r.eventType ?? ''),
    domain: String(r.domain ?? ''),
    entityType: String(r.entityType ?? ''),
    entityId: String(r.entityId ?? ''),
    source: String(r.source ?? ''),
    actorId: String(r.actorId ?? ''),
    changes: safeParse(r.changesJson),
    createdAt: String(r.createdAt ?? ''),
    _rowid: Number(r._rowid ?? 0),
  }));
}

// ── Cron drain arm (P2-7) ──────────────────────────────────────────────────

export interface DrainSummary {
  scanned: number;
  delivered: number;
  errors: number;
  reclaimed?: number;
  seeded?: boolean;
}

/**
 * Reclaim rows whose claim lease expired without finishing (§6.5). Under the
 * attempt cap the claim is released so the next pass retries; over it the row
 * moves to the dead-letter sidecar — never silently dropped.
 */
async function reclaimStale(env: any): Promise<number> {
  const db = env?.DB;
  if (!db?.prepare) return 0;
  const at = nowIso();
  try {
    const res: any = await db
      .prepare(
        `SELECT eventId, attempts FROM hlp_log_delivery
          WHERE consumer = ? AND status = 'claimed' AND leaseUntil IS NOT NULL AND leaseUntil < ?
          LIMIT 50`,
      )
      .bind(OPS_CONSUMER, at)
      .all();
    const rows = ((res?.results ?? []) as any[]);
    let reclaimed = 0;
    for (const r of rows) {
      const key = String(r.eventId ?? '');
      if (!key) continue;
      if ((Number(r.attempts ?? 1) || 1) >= MAX_ATTEMPTS) {
        await fail(env, key, 'lease expired');
      } else {
        await db
          .prepare(`DELETE FROM hlp_log_delivery WHERE consumer = ? AND eventId = ?`)
          .bind(OPS_CONSUMER, key)
          .run();
      }
      reclaimed++;
    }
    return reclaimed;
  } catch {
    return 0;
  }
}

/**
 * The durable fallback for the inline fast path. Bounded, idempotent, and it
 * never scans for work — it only tails rows the inline dispatcher missed.
 *
 * First run seeds the cursor at the current core_log head, so the existing
 * history is not replayed into delivery rows. After that the cursor advances by
 * the monotonic `rowid` (never rewinds, MAX on write).
 */
export async function drainOps(env: any, opts: { limit?: number } = {}): Promise<DrainSummary> {
  const db = env?.DB;
  if (!db || typeof db.prepare !== 'function') return { scanned: 0, delivered: 0, errors: 0 };
  try {
    const exists: any = await db
      .prepare(`SELECT 1 AS ok FROM hlp_log_consumer WHERE consumer = ?`)
      .bind(OPS_CONSUMER)
      .first();
    if (!exists) {
      const head: any = await db.prepare(`SELECT COALESCE(MAX(rowid), 0) AS m FROM core_log`).first();
      await setCursor(env, Number(head?.m ?? 0));
      return { scanned: 0, delivered: 0, errors: 0, seeded: true };
    }
    const reclaimed = await reclaimStale(env);
    const cursor = await readCursor(env);
    const rows = await listAfterCursor(env, cursor, opts.limit ?? 200);
    if (!rows.length) return { scanned: 0, delivered: 0, errors: 0, reclaimed };
    const summary = await dispatchOps(env, rows);
    const last = rows[rows.length - 1];
    await setCursor(env, Number(last?._rowid ?? cursor));
    return { scanned: rows.length, delivered: summary.observed, errors: summary.errors, reclaimed };
  } catch {
    return { scanned: 0, delivered: 0, errors: 1 };
  }
}
