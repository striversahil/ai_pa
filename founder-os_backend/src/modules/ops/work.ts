// modules/ops/work.ts — the Work engine's scoped views + lifecycle sidecar.
//
// The task master is `core_action` (§8.1); this module never invents a second
// one. It answers two questions the routes need:
//   • WHICH tasks may this viewer see (My · Team · Department · Founder)?
//   • what does a lifecycle transition record in the helper sidecar?
//
// The transition itself (`OPEN → ACKNOWLEDGED → IN_PROGRESS → DONE`, plus
// blocked/cancelled/reopen) is a CORE write and lives in
// `modules/core/projectors.ts#transitionTask`; the sidecar timestamps and the
// audit note live here.
export type WorkView = 'my' | 'team' | 'department' | 'founder';

/** Statuses that count as "live work" in every queue. */
export const ACTIVE_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'BLOCKED'] as const;

export interface WorkCaller {
  employeeId: string | null;
  scope: 'OWN' | 'TEAM' | 'DEPARTMENT' | 'ALL' | string;
  visibleEmployeeIds?: string[];
}

export interface WorkWhere {
  view: WorkView;
  scope: string;
  where: Record<string, unknown>;
  /** Employee ids the queue is limited to (empty = not id-limited). */
  ids: string[];
}

async function departmentPeers(p: any, employeeId: string | null): Promise<string[]> {
  if (!employeeId) return [];
  try {
    // Filter validity in JS: the shim's null-comparison is not relied on
    // elsewhere in this codebase (resolveCaller does the same).
    const mine: any[] = await p.coreEmpDept.findMany({ where: { employeeId } }).catch(() => []);
    const deptIds = [...new Set(mine.filter((d) => !d.validTo).map((d) => String(d.departmentId)).filter(Boolean))];
    if (!deptIds.length) return [employeeId];
    const peers: any[] = await p.coreEmpDept
      .findMany({ where: { departmentId: { in: deptIds } } })
      .catch(() => []);
    const ids = new Set<string>(peers.filter((x) => !x.validTo).map((x) => String(x.employeeId)));
    ids.add(employeeId);
    return [...ids];
  } catch {
    return [employeeId];
  }
}

/**
 * Resolve a named view to a status+assignee filter. Returns null when the viewer
 * may not open that view (the route answers 403; scoping never lives here).
 *
 * `founder` is the unscoped view and requires the `ALL` scope (root).
 * `department`/`team` fall back to the caller's own work rather than widening.
 */
export async function resolveWorkView(p: any, caller: WorkCaller, view: WorkView): Promise<WorkWhere | null> {
  const active = { status: { in: [...ACTIVE_STATUSES] } };
  const own = caller.employeeId ? [caller.employeeId] : [];

  if (view === 'founder') {
    if (caller.scope !== 'ALL') return null;
    return { view, scope: caller.scope, where: active, ids: [] };
  }

  if (view === 'my') {
    return { view, scope: caller.scope, where: { ...active, assigneeId: caller.employeeId ?? '__none__' }, ids: own };
  }

  if (view === 'team') {
    const ids =
      caller.scope === 'TEAM'
        ? [...new Set([...(caller.visibleEmployeeIds ?? []), ...own])]
        : caller.scope === 'DEPARTMENT'
          ? await departmentPeers(p, caller.employeeId)
          : own;
    return { view, scope: caller.scope, where: { ...active, assigneeId: { in: ids.length ? ids : ['__none__'] } }, ids };
  }

  // department
  if (caller.scope !== 'DEPARTMENT' && caller.scope !== 'ALL') {
    return { view, scope: caller.scope, where: { ...active, assigneeId: { in: own.length ? own : ['__none__'] } }, ids: own };
  }
  const ids = caller.scope === 'ALL' ? [] : await departmentPeers(p, caller.employeeId);
  return {
    view,
    scope: caller.scope,
    where: ids.length ? { ...active, assigneeId: { in: ids } } : active,
    ids,
  };
}

/** May this caller transition a task owned by `assigneeId`? */
export function canActOnTask(caller: WorkCaller, assigneeId: string | null | undefined): boolean {
  if (caller.scope === 'ALL' || caller.scope === 'DEPARTMENT') return true;
  if (!assigneeId) return false;
  if (caller.employeeId && assigneeId === caller.employeeId) return true;
  return caller.scope === 'TEAM' && (caller.visibleEmployeeIds ?? []).includes(assigneeId);
}

/**
 * Record the lifecycle in the sidecar: when it was acknowledged/started, and the
 * final resolution. First write wins for the timestamps (a second ACKNOWLEDGED
 * never moves the clock); `reopen` clears the resolution.
 */
export async function recordTransitionMeta(env: any, actionId: string, to: string): Promise<void> {
  const db = env?.DB;
  if (!db?.prepare) return;
  const at = new Date().toISOString();
  try {
    await db
      .prepare(
        `INSERT INTO hlp_task_metadata (actionId, createdAt, updatedAt) VALUES (?,?,?)
         ON CONFLICT(actionId) DO NOTHING`,
      )
      .bind(actionId, at, at)
      .run()
      .catch(() => undefined);
    await db
      .prepare(
        `UPDATE hlp_task_metadata SET
           acknowledgedAt = CASE WHEN ? = 'ACKNOWLEDGED' AND acknowledgedAt IS NULL THEN ? ELSE acknowledgedAt END,
           startedAt      = CASE WHEN ? = 'IN_PROGRESS'  AND startedAt IS NULL      THEN ? ELSE startedAt END,
           resolution     = CASE WHEN ? = 'DONE' THEN 'done'
                                 WHEN ? = 'CANCELLED' THEN 'cancelled'
                                 WHEN ? = 'OPEN' THEN NULL
                                 ELSE resolution END,
           updatedAt = ?
         WHERE actionId = ?`,
      )
      .bind(to, at, to, at, to, to, to, at, actionId)
      .run();
  } catch {
    /* the sidecar is additive metadata: a miss must not undo the transition */
  }
}

/** The wire shape of a task (shared by every work view). */
export function shapeWorkAction(a: any, names: Map<string, string>): Record<string, unknown> {
  return {
    id: a.id,
    category: a.category,
    title: a.title,
    entityType: a.entityType ?? null,
    entityId: a.entityId ?? null,
    assigneeId: a.assigneeId ?? null,
    assigneeName: (a.assigneeId && names.get(a.assigneeId)) || null,
    dueAt: a.dueAt ?? null,
    priority: a.priority ?? 'MEDIUM',
    status: a.status,
    createdAt: a.createdAt ?? null,
  };
}