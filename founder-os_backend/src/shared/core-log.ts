// core-log.ts — the ONE audit writer/reader of the application (mig 0218).
//
// Founder request 2026-12-08: every log written inside the application flow
// goes into the common `core_log` table — the CRM dispatch trail and the
// Customer Master trail included. Callers never write SQL against core_log;
// they hand a LogEntry here. Writes are append-only and never throw into the
// action that caused them (an audit hiccup must not fail a dispatch or a save).
//
// The legacy names `CrmScheduleEvent` and `MasterDataAudit` are read-only
// VIEWS over this table (0218), so older readers keep working unchanged.

export type LogDomain = 'crm-dispatch' | 'master-data';

export interface LogEntry {
  domain: LogDomain;
  entityType: string;
  entityId: string;
  action: string;
  refId?: string | null;
  refLabel?: string;
  actorId?: string;
  actorName?: string;
  note?: string | null;
  fromValue?: string | null;
  toValue?: string | null;
  qty?: number | null;
  /** IST day (YYYY-MM-DD); defaults to the IST day of `createdAt`. */
  day?: string;
  changes?: Record<string, unknown>;
  id?: string;
  createdAt?: string;
}

export interface LogRow {
  id: string;
  domain: string;
  entityType: string;
  entityId: string;
  refId: string | null;
  refLabel: string;
  action: string;
  actorId: string;
  actorName: string;
  note: string | null;
  fromValue: string | null;
  toValue: string | null;
  qty: number | null;
  day: string;
  changes: Record<string, unknown>;
  createdAt: string;
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function istDay(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t + 330 * 60_000).toISOString().slice(0, 10);
}

/** A prepared INSERT, for callers that batch it with their own writes. */
export function logStatement(db: D1Database, e: LogEntry): D1PreparedStatement {
  const createdAt = e.createdAt || new Date().toISOString();
  return db.prepare(
    `INSERT INTO core_log (id, domain, entityType, entityId, refId, refLabel, action, actorId, actorName,
       note, fromValue, toValue, qty, day, changesJson, createdAt)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(
    e.id || newId(), e.domain, e.entityType || '', e.entityId || '', e.refId ?? null, e.refLabel || '',
    e.action, e.actorId || '', e.actorName || '', e.note ?? null, e.fromValue ?? null, e.toValue ?? null,
    e.qty ?? null, e.day || istDay(createdAt), JSON.stringify(e.changes ?? {}), createdAt,
  );
}

/** Append one row. Never throws — a failed audit is logged, the action stands. */
export async function writeLog(db: D1Database | null | undefined, e: LogEntry): Promise<void> {
  if (!db) return;
  try {
    await logStatement(db, e).run();
  } catch (err: any) {
    console.warn(`core_log write failed (${e.domain}/${e.action}): ${err?.message ?? err}`);
  }
}

function parseChanges(raw: unknown): Record<string, unknown> {
  try {
    const v = JSON.parse(String(raw ?? '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function toLogRow(r: any): LogRow {
  return {
    id: String(r.id),
    domain: String(r.domain ?? ''),
    entityType: String(r.entityType ?? ''),
    entityId: String(r.entityId ?? ''),
    refId: r.refId == null ? null : String(r.refId),
    refLabel: String(r.refLabel ?? ''),
    action: String(r.action ?? ''),
    actorId: String(r.actorId ?? ''),
    actorName: String(r.actorName ?? ''),
    note: r.note == null ? null : String(r.note),
    fromValue: r.fromValue == null ? null : String(r.fromValue),
    toValue: r.toValue == null ? null : String(r.toValue),
    qty: r.qty == null ? null : Number(r.qty),
    day: String(r.day ?? ''),
    changes: parseChanges(r.changesJson),
    createdAt: String(r.createdAt ?? ''),
  };
}

/** Newest-first trail of one entity, paged by `before` (createdAt cursor). */
export async function listLogs(
  db: D1Database,
  q: { domain: LogDomain; entityId: string; limit?: number; before?: string },
): Promise<LogRow[]> {
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
  const before = String(q.before ?? '').trim();
  const res: any = await db.prepare(
    `SELECT * FROM core_log WHERE domain = ? AND entityId = ? ${before ? 'AND createdAt < ?' : ''}
      ORDER BY createdAt DESC LIMIT ?`,
  ).bind(...(before ? [q.domain, q.entityId, before, limit] : [q.domain, q.entityId, limit])).all();
  return ((res?.results ?? []) as any[]).map(toLogRow);
}
