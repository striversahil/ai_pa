// core-log.ts — the ONE audit writer/reader of the application (migs 0218, 0225).
//
// Founder request 2026-12-08: every log written inside the application flow
// goes into the common `core_log` table — the CRM dispatch trail and the
// Customer Master trail included. Callers never write SQL against core_log;
// they hand a LogEntry here.
//
// Two write contracts, and the difference is not cosmetic:
//
//   logStatement + logInBatch  ATOMIC. The audit INSERT joins the caller's own
//                              db.batch(), which D1 runs as ONE transaction:
//                              both statements commit or neither does. This is
//                              the ONLY sanctioned path for a critical business
//                              mutation (audit.catalogue `atomic: true`).
//
//   writeLog                   BEST-EFFORT. One standalone button, never throws:
//                              an audit hiccup must not fail a dispatch or a
//                              save. Correct for non-critical events only; it
//                              offers NO completeness guarantee, because the
//                              business row may already have committed.
//
// There is deliberately no writeAuditOrFail(): a standalone throwing insert
// cannot undo a mutation that has already committed, so it would promise
// atomicity it cannot deliver. Critical events must ride logInBatch.
//
// prisma.$transaction() is NOT a transaction in this codebase (d1-prisma.ts does
// not support interactive transactions) and may never be used to satisfy an audit
// requirement — guard `core-log` enforces that on every catalogue entry.
//
// The legacy names `CrmScheduleEvent` and `MasterDataAudit` are read-only
// VIEWS over this table (0218), so older readers keep working unchanged.

// An open set: `domain` names the module that logged (it is a grouping key, not an enum),
// so a new module can log without editing this file. Known values live in audit-catalog.ts.
export type LogDomain = string;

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
  // ── canonical envelope (mig 0225). All optional: a caller that cannot state
  // them records nothing rather than a guess (an empty actor is honest, a
  // fabricated one is a lie the audit trail can never take back).
  /** Stable business identity. A retried write with the same value converges. */
  eventId?: string | null;
  /** Catalogue key, e.g. 'estimate.sent'. */
  eventType?: string;
  actorType?: ActorType;
  source?: EventSource;
  correlationId?: string | null;
  causationId?: string | null;
}

export type ActorType = 'USER' | 'SYSTEM' | 'INTEGRATION' | 'AI_AGENT' | 'UNKNOWN';
export type EventSource = 'UI' | 'API' | 'CRON' | 'ZOHO' | 'WHATSAPP' | 'SYSTEM' | 'LEGACY';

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
  /** Envelope (0225). Legacy rows carry '' / null and read as UNKNOWN / LEGACY. */
  eventId: string | null;
  eventType: string;
  actorType: string;
  source: string;
  correlationId: string | null;
  causationId: string | null;
  schemaVersion: number;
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

const LOG_COLUMNS = `(id, domain, entityType, entityId, refId, refLabel, action, actorId, actorName,
       note, fromValue, toValue, qty, day, changesJson, createdAt,
       eventId, eventType, actorType, source, correlationId, causationId, schemaVersion)`;
const LOG_PLACEHOLDERS = '(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';
const LOG_SELECT_VALUES = LOG_PLACEHOLDERS.slice(1, -1);

function logBindArgs(e: LogEntry, createdAt: string): any[] {
  return [
    e.id || newId(), e.domain, e.entityType || '', e.entityId || '', e.refId ?? null, e.refLabel || '',
    e.action, e.actorId || '', e.actorName || '', e.note ?? null, e.fromValue ?? null, e.toValue ?? null,
    e.qty ?? null, e.day || istDay(createdAt), JSON.stringify(e.changes ?? {}), createdAt,
    e.eventId ?? null, e.eventType || '', inferActorType(e) || '', e.source || '',
    e.correlationId ?? null, e.causationId ?? null, SCHEMA_VERSION,
  ];
}

/**
 * A prepared INSERT, for callers that batch it with their own writes.
 *
 * `OR IGNORE` is what makes `ux_core_log_eventId` (partial unique, WHERE eventId
 * IS NOT NULL) behave as the dedupe key the plan describes (§2.2, §9): a replayed
 * write that carries the same `eventId` is dropped instead of raising UNIQUE.
 * That matters most inside a batch — a thrown UNIQUE would roll back the BUSINESS
 * rows committed with the entry (a replayed stock movement must not undo the
 * movement). Rows with no `eventId` are unaffected: the partial index does not
 * cover them, so OR IGNORE is identical to a plain INSERT there.
 */
export function logStatement(db: D1Database, e: LogEntry): D1PreparedStatement {
  const createdAt = e.createdAt || new Date().toISOString();
  return db
    .prepare(`INSERT OR IGNORE INTO core_log ${LOG_COLUMNS} VALUES ${LOG_PLACEHOLDERS}`)
    .bind(...logBindArgs(e, createdAt));
}

/**
 * The SAME core_log row, written only when `table` still holds the row with this
 * primary key at commit time. Use it after a guarded create (`INSERT OR IGNORE`
 * with a freshly minted id): the row exists iff THIS statement inserted it, so a
 * duplicate submission writes no entry.
 *
 * Why not `changes()`: D1 does not reliably carry SQLite's `changes()` counter
 * between statements of a `batch()` (its guidance is to read each statement's
 * `meta.changes`, which only exists after the batch commits). Gating on a counter
 * would silently drop audit rows, so the gate is a plain row-existence predicate
 * instead — same transaction, no counter, provable in SQLite.
 *
 * This is log-AFTER by necessity: only a statement that FOLLOWS the guard can see
 * the row. The batch is still one transaction, so the audit and the mutation
 * commit (or roll back) together. Compose it with `commitGated()`.
 */
export function logStatementIfRow(
  db: D1Database, e: LogEntry, at: { table: string; id: string; liveEnquiry?: { version?: string } },
): D1PreparedStatement {
  // Table names cannot be bound; refuse anything that is not a bare identifier.
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(at?.table ?? ''))) {
    throw new Error(`logStatementIfRow(): unsafe table name ${String(at?.table)}`);
  }
  const createdAt = e.createdAt || new Date().toISOString();
  // For optimistic writes test the same predicate immediately BEFORE the
  // mutation in this batch. No interleaving and no changes() dependency.
  const guard = at.liveEnquiry;
  if (guard && at.table !== 'Enquiry') throw new Error('Invalid enquiry predicate');
  const suffix = guard ? " AND unqualifiedAt = ''" + (guard.version === undefined ? "" : " AND updatedAt = ?") : "";
  return db
    .prepare(
      `INSERT OR IGNORE INTO core_log ${LOG_COLUMNS}
       SELECT ${LOG_SELECT_VALUES} FROM "${at.table}" WHERE "id" = ?${suffix}`,
    )
    .bind(...logBindArgs(e, createdAt), String(at.id), ...(guard?.version === undefined ? [] : [guard.version]));
}

/** Envelope version. Bump only alongside a migration that changes the shape. */
export const SCHEMA_VERSION = 1;

/**
 * Never invent an actor: an explicit actorType wins; otherwise a real actorId makes
 * it USER and no actorId leaves it UNKNOWN. Callers that know better (a cron, Zoho,
 * the AI) must say so — this only refuses to guess 'USER' blindly.
 */
function inferActorType(e: LogEntry): ActorType | '' {
  if (e.actorType) return e.actorType;
  return e.actorId ? 'USER' : 'UNKNOWN';
}

/**
 * Append one row inside the caller's db.batch() — the ATOMIC contract.
 * D1 runs a batch as one transaction: the business write and its audit row commit
 * together or not at all. Throwing on an empty batch would hide a caller bug.
 */
export function logInBatch(db: D1Database, statements: D1PreparedStatement[], e: LogEntry,
  before?: Parameters<typeof logStatementIfRow>[2]): D1PreparedStatement[] {
  if (before) return [logStatementIfRow(db,e,before), ...statements];
  return [...statements, logStatement(db, e)];
}

/**
 * Append one row on its own. Never throws — a failed audit is logged, the action
 * stands. That is the point AND the limit: it cannot cover a business write that
 * has already committed, so it is for non-critical events only (see the header).
 */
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
    eventId: r.eventId == null ? null : String(r.eventId),
    eventType: String(r.eventType ?? ''),
    actorType: String(r.actorType ?? ''),
    source: String(r.source ?? ''),
    correlationId: r.correlationId == null ? null : String(r.correlationId),
    causationId: r.causationId == null ? null : String(r.causationId),
    schemaVersion: r.schemaVersion == null ? SCHEMA_VERSION : Number(r.schemaVersion),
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
    `SELECT * FROM core_log WHERE domain = ? AND entityId = ?
      ${q.entityId ? "AND entityId <> ''" : ''}
      ${['database', 'api-access'].includes(q.domain) ? '' : "AND domain NOT IN ('database','api-access')"}
      ${before ? 'AND createdAt < ?' : ''}
      ORDER BY createdAt DESC LIMIT ?`,
  ).bind(...(before ? [q.domain, q.entityId, before, limit] : [q.domain, q.entityId, limit])).all();
  return ((res?.results ?? []) as any[]).map(toLogRow);
}

/**
 * Every core_log row about ONE entity — the record itself (entityId), a sub-row
 * it owns (refId) or a journey it anchors (correlationId), across ALL domains.
 *
 * This is what the Customer Master drawer's single client trail reads: one
 * table, so a call, a field-visit and a client edit appear in the same stream
 * without a second bespoke audit table. Newest first, paged by `before`.
 */
export async function listEntityTrail(
  db: D1Database,
  id: string,
  q: { limit?: number; before?: string } = {},
): Promise<LogRow[]> {
  const entityId = String(id ?? '').trim();
  if (!entityId) return [];
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
  const before = String(q.before ?? '').trim();
  const res: any = await db.prepare(
    `SELECT * FROM core_log
      WHERE (entityId <> '' AND entityId = ? OR refId = ? OR correlationId = ?) ${before ? 'AND createdAt < ?' : ''}
      ORDER BY createdAt DESC LIMIT ?`,
  ).bind(...(before ? [entityId, entityId, entityId, before, limit] : [entityId, entityId, entityId, limit])).all();
  return ((res?.results ?? []) as any[]).map(toLogRow);
}
