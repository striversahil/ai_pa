// modules/ops/api.ts — read-side queries for the Admin Management console.
//
// Kept out of the route file so handlers stay thin orchestrators. Every list is
// server-paged with a real COUNT(*) (never `rows.length`), and the queue/coverage
// reads are grouped queries — the console never receives a firehose (§12.4).
import { toLogRow, type LogRow } from '../../shared/core-log';
import { TRIAGE_EVENT_TYPES } from '../../shared/audit-catalog';
import { conditionHash, evaluateCondition, type Condition } from './conditions';
import { previewToRow } from './queue';
import type { Rule, RuleActionKind } from './rules';

export interface OpsPageReq {
  page: number;
  limit: number;
  offset: number;
  q: string;
}

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export function pageOf<T>(rows: T[], total: number, req: OpsPageReq): Page<T> {
  return { rows, total, page: req.page, limit: req.limit, totalPages: Math.max(1, Math.ceil(total / req.limit)) };
}

export function searchWhere(cols: string[], q: string, start = 1): { sql: string; binds: unknown[] } {
  if (!q) return { sql: '', binds: [] };
  const pat = `%${q.toLowerCase()}%`;
  return { sql: `(${cols.map((c) => `LOWER(COALESCE(${c}, '')) LIKE ?`).join(' OR ')})`, binds: cols.map(() => pat) };
}

// ── Coverage ledger + KPI (§6, §13) ─────────────────────────────────────────

export interface CoverageRow {
  eventType: string;
  conditionHash: string;
  decision: string;
  priority: number;
  reviewAt: string | null;
  decidedBy: string;
  updatedAt: string;
  ruleId: string | null;
  ruleName: string;
  ruleEnabled: boolean;
  ruleVersion: number | null;
}

export async function listCoverage(db: any, req: OpsPageReq, eventType = ''): Promise<Page<CoverageRow>> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (eventType) {
    where.push('c.eventType = ?');
    binds.push(eventType);
  }
  const search = searchWhere(['c.eventType', 'r.name'], req.q);
  if (search.sql) {
    where.push(search.sql);
    binds.push(...search.binds);
  }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const from = `hlp_log_coverage c LEFT JOIN hlp_event_rule r ON r.eventType = c.eventType AND r.conditionHash = c.conditionHash`;
  const [pageRes, totalRes] = await db.batch([
    db
      .prepare(
        `SELECT c.eventType, c.conditionHash, c.decision, c.priority, c.reviewAt, c.decidedBy, c.updatedAt,
                r.id AS ruleId, r.name AS ruleName, r.enabled AS ruleEnabled, r.version AS ruleVersion
           FROM ${from}${whereSql}
          ORDER BY c.priority ASC, c.eventType ASC
          LIMIT ? OFFSET ?`,
      )
      .bind(...binds, req.limit, req.offset),
    db.prepare(`SELECT COUNT(*) AS total FROM ${from}${whereSql}`).bind(...binds),
  ]);
  const rows = ((pageRes?.results ?? []) as any[]).map((r) => ({
    eventType: String(r.eventType ?? ''),
    conditionHash: String(r.conditionHash ?? ''),
    decision: String(r.decision ?? ''),
    priority: Number(r.priority ?? 100) || 0,
    reviewAt: r.reviewAt == null ? null : String(r.reviewAt),
    decidedBy: String(r.decidedBy ?? ''),
    updatedAt: String(r.updatedAt ?? ''),
    ruleId: r.ruleId == null ? null : String(r.ruleId),
    ruleName: String(r.ruleName ?? ''),
    ruleEnabled: Number(r.ruleEnabled ?? 1) !== 0,
    ruleVersion: r.ruleVersion == null ? null : Number(r.ruleVersion),
  }));
  return pageOf(rows, Number(((totalRes?.results ?? []) as any[])[0]?.total ?? 0), req);
}

export interface CoverageKpi {
  eligibleTypes: number;
  coveredTypes: number;
  uncoveredTypes: number;
  coveragePercent: number;
  queued: { rows: number; groups: number };
  decisions: Record<string, number>;
}

/** The honest metric: "% of triage-eligible event types with a decision" (§12.5). */
export async function coverageKpi(db: any): Promise<CoverageKpi> {
  const eligibleTypes = TRIAGE_EVENT_TYPES.size;
  const [covRes, queueRes, decRes] = await db.batch([
    db.prepare(`SELECT COUNT(DISTINCT eventType) AS n FROM hlp_log_coverage`),
    db.prepare(`SELECT COUNT(*) AS rows, COUNT(DISTINCT eventType || '|' || entityType) AS groups FROM hlp_resolution_queue`),
    db.prepare(`SELECT decision, COUNT(*) AS n FROM hlp_log_coverage GROUP BY decision`),
  ]);
  const coveredTypes = Number(((covRes?.results ?? []) as any[])[0]?.n ?? 0);
  const queuedRow = ((queueRes?.results ?? []) as any[])[0] ?? {};
  const decisions: Record<string, number> = {};
  for (const r of ((decRes?.results ?? []) as any[])) decisions[String(r.decision ?? '')] = Number(r.n ?? 0);
  return {
    eligibleTypes,
    coveredTypes,
    uncoveredTypes: Math.max(0, eligibleTypes - coveredTypes),
    coveragePercent: eligibleTypes ? Math.round((Math.min(coveredTypes, eligibleTypes) / eligibleTypes) * 100) : 0,
    queued: { rows: Number(queuedRow.rows ?? 0), groups: Number(queuedRow.groups ?? 0) },
    decisions,
  };
}

// ── Rules ───────────────────────────────────────────────────────────────────

export interface RuleRow {
  id: string;
  eventType: string;
  name: string;
  priority: number;
  enabled: boolean;
  continueMatch: boolean;
  conditionJson: string;
  conditionHash: string;
  version: number;
  note: string;
  updatedAt: string;
  actions: { kind: string; params: Record<string, unknown> }[];
}

export async function listRulesPage(db: any, req: OpsPageReq, eventType = ''): Promise<Page<RuleRow>> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (eventType) {
    where.push('eventType = ?');
    binds.push(eventType);
  }
  const search = searchWhere(['eventType', 'name'], req.q);
  if (search.sql) {
    where.push(search.sql);
    binds.push(...search.binds);
  }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const [pageRes, totalRes] = await db.batch([
    db
      .prepare(
        `SELECT id, eventType, name, priority, enabled, continueMatch, conditionJson, conditionHash, version, note, updatedAt
           FROM hlp_event_rule${whereSql} ORDER BY priority ASC, eventType ASC LIMIT ? OFFSET ?`,
      )
      .bind(...binds, req.limit, req.offset),
    db.prepare(`SELECT COUNT(*) AS total FROM hlp_event_rule${whereSql}`).bind(...binds),
  ]);
  const rows = ((pageRes?.results ?? []) as any[]);
  const actions = await loadActions(db, rows.map((r) => String(r.id)));
  return pageOf(
    rows.map((r) => ruleRow(r, actions.get(String(r.id)) ?? [])),
    Number(((totalRes?.results ?? []) as any[])[0]?.total ?? 0),
    req,
  );
}

async function loadActions(db: any, ids: string[]): Promise<Map<string, { kind: string; params: Record<string, unknown> }[]>> {
  const out = new Map<string, { kind: string; params: Record<string, unknown> }[]>();
  if (!ids.length) return out;
  const res: any = await db
    .prepare(
      `SELECT ruleId, kind, paramsJson FROM hlp_event_rule_action
        WHERE ruleId IN (${ids.map(() => '?').join(',')}) ORDER BY ord ASC`,
    )
    .bind(...ids)
    .all();
  for (const a of ((res?.results ?? []) as any[])) {
    const list = out.get(String(a.ruleId)) ?? [];
    let params: Record<string, unknown> = {};
    try {
      const v = JSON.parse(String(a.paramsJson ?? '{}'));
      if (v && typeof v === 'object') params = v as Record<string, unknown>;
    } catch {
      /* ignore */
    }
    list.push({ kind: String(a.kind ?? ''), params });
    out.set(String(a.ruleId), list);
  }
  return out;
}

function ruleRow(r: any, actions: { kind: string; params: Record<string, unknown> }[]): RuleRow {
  return {
    id: String(r.id ?? ''),
    eventType: String(r.eventType ?? ''),
    name: String(r.name ?? ''),
    priority: Number(r.priority ?? 100) || 0,
    enabled: Number(r.enabled ?? 1) !== 0,
    continueMatch: Number(r.continueMatch ?? 0) !== 0,
    conditionJson: String(r.conditionJson ?? '{}'),
    conditionHash: String(r.conditionHash ?? ''),
    version: Number(r.version ?? 1) || 1,
    note: String(r.note ?? ''),
    updatedAt: String(r.updatedAt ?? ''),
    actions,
  };
}

export async function getRuleRow(db: any, id: string): Promise<RuleRow | null> {
  const r: any = await db.prepare(`SELECT * FROM hlp_event_rule WHERE id = ?`).bind(id).first();
  if (!r) return null;
  const actions = await loadActions(db, [String(r.id)]);
  return ruleRow(r, actions.get(String(r.id)) ?? []);
}

function parseJsonObject(raw: unknown): Record<string, unknown> {
  try {
    const v = JSON.parse(String(raw ?? '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The full rule as the writer needs it (edit / retire / backfill). */
export async function getRuleForEdit(db: any, id: string): Promise<Rule | null> {
  const r: any = await db.prepare(`SELECT * FROM hlp_event_rule WHERE id = ?`).bind(String(id)).first();
  if (!r) return null;
  const actions = await loadActions(db, [String(r.id)]);
  return {
    id: String(r.id),
    eventType: String(r.eventType ?? ''),
    name: String(r.name ?? ''),
    priority: Number(r.priority ?? 100) || 0,
    enabled: Number(r.enabled ?? 1) !== 0,
    continueMatch: Number(r.continueMatch ?? 0) !== 0,
    condition: parseJsonObject(r.conditionJson) as Condition,
    conditionHash: String(r.conditionHash ?? ''),
    version: Number(r.version ?? 1) || 1,
    note: String(r.note ?? ''),
    createdAt: String(r.createdAt ?? ''),
    updatedAt: String(r.updatedAt ?? ''),
    actions: (actions.get(String(r.id)) ?? []).map((a) => ({ kind: a.kind as RuleActionKind, params: a.params })),
  };
}

/** "The last N rows this rule swallowed" — the effects inspector (§6.3). */
export async function ruleEffects(db: any, ruleId: string, limit = 20): Promise<any[]> {
  const take = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const res: any = await db
    .prepare(
      `SELECT d.eventId, d.resolution, d.resolvedAt, l.eventType, l.entityType, l.entityId, l.createdAt
         FROM hlp_log_delivery d LEFT JOIN core_log l ON l.id = d.eventId
        WHERE d.consumer = 'ops-dispatch' AND d.ruleId = ?
        ORDER BY d.resolvedAt DESC LIMIT ?`,
    )
    .bind(ruleId, take)
    .all();
  return ((res?.results ?? []) as any[]).map((r) => ({
    eventId: String(r.eventId ?? ''),
    resolution: String(r.resolution ?? ''),
    resolvedAt: String(r.resolvedAt ?? ''),
    eventType: String(r.eventType ?? ''),
    entityType: String(r.entityType ?? ''),
    entityId: String(r.entityId ?? ''),
    createdAt: String(r.createdAt ?? ''),
  }));
}

// ── Preview + trail ─────────────────────────────────────────────────────────

/** "Applies to N now, and future matching rows" (§12.2) — no write. */
export async function previewCondition(
  db: any,
  eventType: string,
  condition: Condition | null | undefined,
): Promise<{ scanned: number; matched: number; hash: string; sample: Record<string, unknown>[] }> {
  const res: any = await db
    .prepare(`SELECT logId, entityType, entityId, payloadPreview FROM hlp_resolution_queue WHERE eventType = ? ORDER BY lastSeenAt DESC LIMIT 2000`)
    .bind(String(eventType ?? ''))
    .all();
  const rows = ((res?.results ?? []) as any[]);
  const sample: Record<string, unknown>[] = [];
  let matched = 0;
  for (const r of rows) {
    const row = previewToRow(r.payloadPreview, {
      eventType: String(eventType ?? ''),
      entityType: String(r.entityType ?? ''),
      entityId: String(r.entityId ?? ''),
    });
    if (!evaluateCondition(condition, row)) continue;
    matched++;
    if (sample.length < 5) {
      try {
        sample.push({ logId: String(r.logId ?? ''), preview: JSON.parse(String(r.payloadPreview ?? '{}')) });
      } catch {
        sample.push({ logId: String(r.logId ?? '') });
      }
    }
  }
  return { scanned: rows.length, matched, hash: conditionHash(condition), sample };
}

export interface TrailQuery {
  eventType: string;
  entityType: string;
  entityId: string;
  before: string;
  limit: number;
}

export async function listTrail(db: any, q: TrailQuery): Promise<{ rows: LogRow[]; next: string | null }> {
  const parts: string[] = [];
  const binds: unknown[] = [];
  if (q.eventType) {
    parts.push('eventType = ?');
    binds.push(q.eventType);
  }
  if (q.entityType) {
    parts.push('entityType = ?');
    binds.push(q.entityType);
  }
  if (q.entityId) {
    parts.push("entityId = ? AND entityId <> ''");
    binds.push(q.entityId);
  }
  if (q.before) {
    parts.push('createdAt < ?');
    binds.push(q.before);
  }
  const where = parts.length ? ` WHERE ${parts.join(' AND ')}` : '';
  const res: any = await db
    .prepare(`SELECT * FROM core_log${where} ORDER BY createdAt DESC LIMIT ?`)
    .bind(...binds, q.limit)
    .all();
  const rows = ((res?.results ?? []) as any[]).map(toLogRow);
  const next = rows.length === q.limit ? rows[rows.length - 1].createdAt : null;
  return { rows, next };
}
