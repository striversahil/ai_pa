// modules/ops/work-api.ts — the console's management read of live work
// (§12.3, P3-6). Split from api.ts to keep both files under the 400-line
// limit; the task master is `core_action` (never a second table), read
// unscoped because the console is `requireAdminScope`.
import { pageOf, searchWhere, type OpsPageReq, type Page } from './api';

// Paged with a real COUNT(*) like every other console list.
export interface OpsWorkRow {
  id: string;
  category: string;
  title: string;
  entityType: string | null;
  entityId: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueAt: string | null;
  priority: string;
  status: string;
  createdAt: string | null;
}

/** Statuses that count as live work in every queue (mirror of ops/work.ts). */
const ACTIVE_WORK = "('OPEN','ACKNOWLEDGED','IN_PROGRESS','BLOCKED')";

export async function listOpenWork(db: any, req: OpsPageReq): Promise<Page<OpsWorkRow>> {
  const search = searchWhere(['a.title', 'a.category', 'a.assigneeId', 'e.fullName'], req.q);
  const where = `WHERE a.status IN ${ACTIVE_WORK}${search.sql ? ` AND ${search.sql}` : ''}`;
  const totalRow: any = await db
    .prepare(`SELECT COUNT(*) AS n FROM core_action a LEFT JOIN core_employee e ON e.id = a.assigneeId ${where}`)
    .bind(...search.binds)
    .first();
  const res: any = await db
    .prepare(
      `SELECT a.id, a.category, a.title, a.entityType, a.entityId, a.assigneeId,
              COALESCE(NULLIF(e.fullName, ''), e.displayName) AS assigneeName,
              a.dueAt, a.priority, a.status, a.createdAt
         FROM core_action a LEFT JOIN core_employee e ON e.id = a.assigneeId
         ${where}
         ORDER BY a.createdAt DESC, a.id DESC
         LIMIT ? OFFSET ?`,
    )
    .bind(...search.binds, req.limit, req.offset)
    .all();
  return pageOf(((res?.results ?? []) as OpsWorkRow[]), Number(totalRow?.n ?? 0), req);
}

export interface AssignmentExceptionRow {
  id: string;
  logId: string;
  entityType: string;
  entityId: string;
  reason: string;
  at: string;
}

/** Rows whose recipient resolved to no login (§8.3). Newest first, capped. */
export async function listAssignmentExceptions(db: any, limit = 100): Promise<AssignmentExceptionRow[]> {
  const cap = Math.min(Math.max(1, Number(limit) || 100), 500);
  const res: any = await db
    .prepare(
      `SELECT id, logId, entityType, entityId, reason, at
         FROM hlp_assignment_exception
        ORDER BY at DESC, id DESC
        LIMIT ?`,
    )
    .bind(cap)
    .all();
  return (res?.results ?? []) as AssignmentExceptionRow[];
}
