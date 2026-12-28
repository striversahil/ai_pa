// audit.ts — the canonical audit trail, queryable (Phase 1 of the core-log
// unification).
//
// core_log is the ONE history of business activity (mig 0218, envelope 0225).
// This route is its read surface: one chronological trail, filtered by the
// dimensions the envelope made queryable — who, what kind of event, which
// journey, which entity, which day.
//
// Gate: admin scope. The trail spans every domain (master data, dispatch,
// later enquiries, estimates, access), so it is not scoped per module here.
// A module's own trail keeps its own narrower gate (e.g. the Customer Master
// drawer's /api/master-data/customers/:id/log, which any record viewer may read).
//
// Read-only by construction: there is no write verb, and no row is ever edited
// or deleted — an audit trail that can be rewritten is not an audit trail.
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { requireAdminScope } from '../context';
import { AUDIT_CATALOG, type AuditEventDef } from '../../shared/audit-catalog';
import { toLogRow, type LogRow } from '../../shared/core-log';
import { writeError } from '../http';

const MAX_LIMIT = 200;

export interface AuditQuery {
  domain: string;
  eventType: string;
  actorId: string;
  entityType: string;
  entityId: string;
  correlationId: string;
  day: string;
  before: string;
  limit: number;
}

/** Parse the query string. Unknown params are ignored, never an error: a stale
 *  bookmark must still return the trail rather than a 400. */
export function parseAuditQuery(q: Record<string, string | undefined>): AuditQuery {
  const s = (k: string) => String(q[k] ?? '').trim();
  const raw = Number(s('limit'));
  return {
    domain: s('domain'),
    eventType: s('eventType'),
    actorId: s('actorId'),
    entityType: s('entityType'),
    entityId: s('entityId'),
    correlationId: s('correlationId'),
    day: s('day'),
    before: s('before'),
    limit: Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), MAX_LIMIT) : 50,
  };
}

/** WHERE clause + binds for the filters that are set. `before` is the paging
 *  cursor (createdAt of the last row already shown), never an offset. */
export function auditWhere(q: AuditQuery): { sql: string; binds: unknown[] } {
  const parts: string[] = [];
  const binds: unknown[] = [];
  const eq = (col: string, v: string) => {
    if (!v) return;
    parts.push(`${col} = ?`);
    binds.push(v);
  };
  eq('domain', q.domain);
  eq('eventType', q.eventType);
  eq('actorId', q.actorId);
  eq('entityType', q.entityType);
  eq('entityId', q.entityId);
  eq('correlationId', q.correlationId);
  eq('day', q.day);
  if (q.actorId) parts.push("actorId <> ''");
  if (q.entityId) parts.push("entityId <> ''");
  if (q.domain && !['database', 'api-access'].includes(q.domain)) parts.push("domain NOT IN ('database','api-access')");
  if (q.before) {
    parts.push('createdAt < ?');
    binds.push(q.before);
  }
  return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', binds };
}

export async function listAudit(db: D1Database, q: AuditQuery): Promise<LogRow[]> {
  const { sql, binds } = auditWhere(q);
  const res: any = await db.prepare(
    `SELECT * FROM core_log ${sql} ORDER BY createdAt DESC LIMIT ?`,
  ).bind(...binds, q.limit).all();
  return ((res?.results ?? []) as any[]).map(toLogRow);
}

/** The catalogue as the UI needs it: what an eventType means, in words. */
export function cataloguePayload(): AuditEventDef[] {
  return [...AUDIT_CATALOG];
}

export function registerAuditRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/audit', async (c) => {
    try {
      await requireAdminScope(c);
      const q = parseAuditQuery(c.req.query() as Record<string, string | undefined>);
      const rows = await listAudit(c.env.DB, q);
      // `next` is the cursor for the following page; null when this page is the tail.
      const next = rows.length === q.limit ? rows[rows.length - 1].createdAt : null;
      return c.json({ rows, next, limit: q.limit });
    } catch (e) {
      return writeError(c, e, 'could not load the audit trail');
    }
  });

  // The catalogue is static and public to admins: it is what makes an eventType
  // readable, and it is the same list the guards check.
  app.get('/api/audit/catalogue', async (c) => {
    try {
      await requireAdminScope(c);
      return c.json({ events: cataloguePayload() });
    } catch (e) {
      return writeError(c, e, 'could not load the audit catalogue');
    }
  });
}
