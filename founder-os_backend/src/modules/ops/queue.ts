// modules/ops/queue.ts — the materialized "needs a human" queue (§6.1, §12.1).
//
// The queue holds ONLY rows no coverage matched, and it SHRINKS as coverage
// grows. `core_log` stays the source of truth; this is a read model so the
// console can group by (eventType, entityType) with a real COUNT(*) instead of
// scanning the ledger. Grouping hides repeats — it never hides a new payload
// shape, which fails the rule and re-surfaces under the same group.
import { evaluateCondition, readPath, type Condition, type EvalRow } from './conditions';
import type { Rule } from './rules';
import { previewOf, redactChanges, type OpsEntry } from './entry';

export interface UnclassifiedGroup {
  eventType: string;
  entityType: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  preview: Record<string, unknown>;
  /** Field-presence strip over a bounded sample (§12.1). */
  fields: { path: string; present: number; total: number }[];
  /** Changed-field expansion for `*.updated`, read from `changes`. */
  changed: { field: string; count: number }[];
}

export interface UnclassifiedPage {
  groups: UnclassifiedGroup[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  totals: { rows: number; groups: number };
}

const SAMPLE_PER_TYPE = 200;

function nowIso(): string {
  return new Date().toISOString();
}

/** Parse a stored preview back into an evaluation row (the payload IS the row). */
export function previewToRow(previewJson: unknown, fallback: Partial<EvalRow>): EvalRow {
  let p: Record<string, unknown> = {};
  try {
    const v = JSON.parse(String(previewJson ?? '{}'));
    if (v && typeof v === 'object') p = v as Record<string, unknown>;
  } catch {
    /* fall back to the columns */
  }
  const changes = (p.changes && typeof p.changes === 'object' ? p.changes : {}) as Record<string, unknown>;
  return {
    eventType: fallback.eventType,
    domain: String(p.domain ?? fallback.domain ?? ''),
    source: String(p.source ?? fallback.source ?? ''),
    entityType: String(p.entityType ?? fallback.entityType ?? ''),
    entityId: String(p.entityId ?? fallback.entityId ?? ''),
    actorId: String(fallback.actorId ?? ''),
    changes,
    payload: changes,
  };
}

/** Upsert one unmatched row. Idempotent on the ledger row id. */
export async function enqueueUnmatched(env: any, entry: OpsEntry): Promise<void> {
  const db = env?.DB;
  if (!db?.prepare) return;
  const logId = String(entry.id || entry.eventId || '').trim();
  if (!logId) return;
  const at = String(entry.createdAt || '').trim() || nowIso();
  try {
    await db
      .prepare(
        `INSERT INTO hlp_resolution_queue (logId, eventType, entityType, entityId, domain, payloadPreview, firstSeenAt, lastSeenAt)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(logId) DO UPDATE SET lastSeenAt = excluded.lastSeenAt, payloadPreview = excluded.payloadPreview`,
      )
      .bind(
        logId, String(entry.eventType ?? ''), String(entry.entityType ?? ''), String(entry.entityId ?? ''),
        String(entry.domain ?? ''), previewOf(entry), at, at,
      )
      .run();
  } catch (cause) {
    // The dispatcher records failure. Never mark a missing decision as delivered.
    throw new Error('Unclassified event could not be queued', { cause });
  }
}

/**
 * Grouped page. GROUP BY (eventType, entityType) with COUNT(*) — never
 * `rows.length` (§12.4). Preview + field presence come from a bounded recent
 * sample so the strip is trustworthy without an N+1 per group.
 */
export async function listUnclassifiedGroups(
  db: any,
  req: { page: number; limit: number; offset: number; q: string },
  sort: 'count' | 'recent' = 'count',
  eventTypeFilter = '',
): Promise<UnclassifiedPage> {
  const empty: UnclassifiedPage = { groups: [], total: 0, page: req.page, limit: req.limit, totalPages: 1, totals: { rows: 0, groups: 0 } };
  if (!db?.prepare) return empty;

  const where: string[] = [];
  const binds: unknown[] = [];
  if (eventTypeFilter) {
    where.push('eventType = ?');
    binds.push(eventTypeFilter);
  }
  if (req.q) {
    where.push('(LOWER(eventType) LIKE ? OR LOWER(entityType) LIKE ? OR LOWER(entityId) LIKE ?)');
    const pat = `%${req.q.toLowerCase()}%`;
    binds.push(pat, pat, pat);
  }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const order = sort === 'recent' ? 'MAX(lastSeenAt) DESC' : 'COUNT(*) DESC, MAX(lastSeenAt) DESC';

  const [pageRes, totalRes, statRes] = await db.batch([
    db
      .prepare(
        `SELECT eventType, entityType, COUNT(*) AS count, MIN(firstSeenAt) AS firstSeenAt, MAX(lastSeenAt) AS lastSeenAt
           FROM hlp_resolution_queue${whereSql}
          GROUP BY eventType, entityType
          ORDER BY ${order}
          LIMIT ? OFFSET ?`,
      )
      .bind(...binds, req.limit, req.offset),
    db
      .prepare(`SELECT COUNT(*) AS total FROM (SELECT 1 FROM hlp_resolution_queue${whereSql} GROUP BY eventType, entityType)`)
      .bind(...binds),
    db.prepare(`SELECT COUNT(*) AS rows, COUNT(DISTINCT eventType || '|' || entityType) AS groups FROM hlp_resolution_queue`),
  ]);

  const groups = ((pageRes?.results ?? []) as any[]).map((g) => ({
    eventType: String(g.eventType ?? ''),
    entityType: String(g.entityType ?? ''),
    count: Number(g.count ?? 0),
    firstSeenAt: String(g.firstSeenAt ?? ''),
    lastSeenAt: String(g.lastSeenAt ?? ''),
  }));
  const total = Number(((totalRes?.results ?? []) as any[])[0]?.total ?? 0);
  const statRow = ((statRes?.results ?? []) as any[])[0] ?? {};
  const totals = { rows: Number(statRow.rows ?? 0), groups: Number(statRow.groups ?? 0) };

  // One bounded sample for the whole page's eventTypes → previews + presence.
  const types = [...new Set(groups.map((g) => g.eventType).filter(Boolean))];
  const samples = types.length
    ? ((await db
        .prepare(
          `SELECT eventType, entityType, entityId, payloadPreview FROM hlp_resolution_queue
            WHERE eventType IN (${types.map(() => '?').join(',')})
            ORDER BY lastSeenAt DESC LIMIT ?`,
        )
        .bind(...types, SAMPLE_PER_TYPE)
        .all())?.results ?? []) as any[]
    : [];

  const enriched = groups.map((g) => {
    const mine = samples.filter((s) => String(s.eventType) === g.eventType && String(s.entityType) === g.entityType);
    const first = mine[0];
    const preview = previewSafe(first?.payloadPreview);
    const keyCounts = new Map<string, number>();
    const changedCounts = new Map<string, number>();
    for (const s of mine) {
      const p = previewSafe(s.payloadPreview);
      const changes = (p.changes && typeof p.changes === 'object' ? p.changes : {}) as Record<string, unknown>;
      for (const k of Object.keys(changes)) {
        keyCounts.set(`changes.${k}`, (keyCounts.get(`changes.${k}`) ?? 0) + 1);
        changedCounts.set(k, (changedCounts.get(k) ?? 0) + 1);
      }
    }
    const sampleTotal = mine.length || g.count;
    return {
      ...g,
      preview,
      fields: [...keyCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([path, present]) => ({ path, present, total: sampleTotal })),
      changed: [...changedCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([field, count]) => ({ field, count })),
    };
  });

  return {
    groups: enriched,
    total,
    page: req.page,
    limit: req.limit,
    totalPages: Math.max(1, Math.ceil(total / req.limit)),
    totals,
  };
}

function previewSafe(raw: unknown): Record<string, unknown> {
  try {
    const v = JSON.parse(String(raw ?? '{}'));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Silent backfill (§6.4): resolve the EXISTING unmatched rows a new rule now
 * covers. Ignore/no-notify only — history is never re-notified, and it never
 * creates tasks. Idempotent via `hlp_log_delivery`, one-shot and bounded.
 */
export async function backfillRule(
  env: any,
  rule: Rule,
  opts: { limit?: number } = {},
): Promise<{ scanned: number; resolved: number }> {
  const db = env?.DB;
  if (!db?.prepare) return { scanned: 0, resolved: 0 };
  const limit = Math.min(Math.max(Number(opts.limit) || 2000, 1), 5000);
  const res: any = await db
    .prepare(
      `SELECT logId, eventType, entityType, entityId, domain, payloadPreview
         FROM hlp_resolution_queue WHERE eventType = ? ORDER BY lastSeenAt DESC LIMIT ?`,
    )
    .bind(rule.eventType, limit)
    .all();
  const rows = ((res?.results ?? []) as any[]);
  const at = nowIso();
  const resolution = rule.actions.some((a) => a.kind === 'notify') ? 'notify' : 'ignore';
  let resolved = 0;
  const statements: D1PreparedStatement[] = [];
  const toDelete: string[] = [];
  for (const r of rows) {
    const row = previewToRow(r.payloadPreview, {
      eventType: String(r.eventType ?? ''),
      entityType: String(r.entityType ?? ''),
      entityId: String(r.entityId ?? ''),
      domain: String(r.domain ?? ''),
    });
    if (!evaluateCondition(rule.condition, row)) continue;
    const logId = String(r.logId ?? '');
    toDelete.push(logId);
    statements.push(
      db
        .prepare(
          `INSERT INTO hlp_log_delivery (consumer, eventId, status, attempts, ruleId, resolution, resolvedAt)
           VALUES ('ops-dispatch', ?, 'done', 1, ?, ?, ?)
           ON CONFLICT(consumer, eventId) DO NOTHING`,
        )
        .bind(logId, rule.id, `backfilled:${resolution}`, at),
    );
    resolved++;
    if (statements.length >= 100) {
      await db.batch(statements.splice(0));
    }
  }
  if (statements.length) await db.batch(statements);
  // Delete resolved rows in bounded chunks (the queue must shrink).
  for (let i = 0; i < toDelete.length; i += 100) {
    const chunk = toDelete.slice(i, i + 100);
    await db
      .prepare(`DELETE FROM hlp_resolution_queue WHERE logId IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk)
      .run();
  }
  return { scanned: rows.length, resolved };
}

/** Coverage KPI inputs (§13): eligible types vs covered types, rows vs queued. */
export async function coverageTotals(db: any): Promise<{ coveredTypes: number; decisionCounts: Record<string, number> }> {
  const decisionCounts: Record<string, number> = {};
  if (!db?.prepare) return { coveredTypes: 0, decisionCounts };
  try {
    const res: any = await db.prepare(`SELECT decision, COUNT(*) AS n FROM hlp_log_coverage GROUP BY decision`).all();
    for (const r of ((res?.results ?? []) as any[])) decisionCounts[String(r.decision ?? '')] = Number(r.n ?? 0);
  } catch {
    /* table may be absent in a stripped env */
  }
  const coveredTypes = Number(
    (
      (await db.prepare(`SELECT COUNT(DISTINCT eventType) AS n FROM hlp_log_coverage`).first()) as any
    )?.n ?? 0,
  );
  return { coveredTypes, decisionCounts };
}

/** Re-export so the routes keep one import surface for the preview redactor. */
export { redactChanges, readPath };
export type { Condition };
