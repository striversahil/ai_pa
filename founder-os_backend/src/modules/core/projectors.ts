// modules/core/projectors.ts — Phase 2: estimate-followup projection +
// log-only escalation sweep. Idempotent: at most one OPEN action per
// (Estimate, estimateId, estimate_followup). Never throws to callers —
// projection failures are returned as { error } and the read proceeds.
import { logger } from '../../shared/logger';

const CATEGORY = 'estimate_followup';
const CLOSED_ESTIMATE = new Set(['accepted', 'declined', 'converted', 'cancelled', 'expired', 'void']);

function newId(): string {
  const g: any = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

export interface ProjectionSummary {
  opened: number;
  reassigned: number;
  resolved: number;
  skipped: number;
  error?: string;
}

async function writeAudit(p: any, entityId: string, operation: string, changes: Record<string, unknown>, reason: string): Promise<void> {
  try {
    await p.coreAuditEvent.create({
      data: {
        id: newId(),
        actorType: 'SYSTEM',
        actorId: null,
        source: 'core-projector',
        entityType: 'core_action',
        entityId,
        operation,
        changes: JSON.stringify(changes),
        reason,
      },
    });
  } catch { /* audit best-effort */ }
}

/**
 * One OPEN follow-up action per currently-assigned estimate. Holder moves →
 * action reassigned (audited). Estimate closed → OPEN action auto-resolved.
 * Capped (default 500) to bound Worker CPU; reruns converge.
 */
export async function projectEstimateFollowups(p: any, limit = 500): Promise<ProjectionSummary> {
  const summary: ProjectionSummary = { opened: 0, reassigned: 0, resolved: 0, skipped: 0 };
  try {
    const [assignments, regions] = await Promise.all([
      p.estimateAssignment.findMany({ where: { status: 'assigned' }, orderBy: { assignedAt: 'desc' }, take: limit }),
      p.coreRegion.findMany({}).catch(() => []),
    ]);
    if (!assignments.length) return summary;
    const ids = [...new Set(assignments.map((a: any) => a.estimateId))];
    const [estimates, openActions] = await Promise.all([
      p.estimate.findMany({ where: { estimateId: { in: ids } } }).catch(() => []),
      p.coreAction.findMany({ where: { entityType: 'Estimate', category: CATEGORY, status: 'OPEN' } }).catch(() => []),
    ]);
    const estById = new Map((estimates as any[]).map((e) => [e.estimateId, e]));
    const actionByEst = new Map((openActions as any[]).filter((a) => a.entityId).map((a) => [a.entityId, a]));
    const regionByCode = new Map((regions as any[]).map((r: any) => [r.code, r.id]));

    for (const a of assignments as any[]) {
      const est = estById.get(a.estimateId);
      if (!est) { summary.skipped++; continue; }
      const existing = actionByEst.get(a.estimateId);
      if (CLOSED_ESTIMATE.has(String(est.status ?? '').toLowerCase())) {
        if (existing) {
          await p.coreAction.update({ where: { id: existing.id }, data: { status: 'DONE', completedBy: 'system', completedAt: nowIso(), updatedAt: nowIso() } });
          await writeAudit(p, existing.id, 'update', { autoResolve: true, estimateStatus: est.status }, 'core-projector: estimate closed');
          summary.resolved++;
        } else summary.skipped++;
        continue;
      }
      const title = `Follow up: ${String(est.customerName || est.title || 'customer').slice(0, 80)} · ${String(est.estimateNumber || a.estimateId).slice(0, 24)}`;
      const dueAt = (est as any).nextStepDate ?? null;
      const regionId = regionByCode.get(String((est as any).region ?? '')) ?? null;
      if (!existing) {
        const id = newId();
        await p.coreAction.create({
          data: {
            id, category: CATEGORY, title, entityType: 'Estimate', entityId: a.estimateId,
            assigneeId: a.telecallerId ?? null, departmentId: 'dept-sales', regionId,
            dueAt, priority: 'MEDIUM', status: 'OPEN',
            escalationPolicyId: 'estimate_followup', nextEscalationAt: dueAt,
          },
        });
        await writeAudit(p, id, 'create', { projector: CATEGORY, estimateId: a.estimateId }, 'core-projector: opened follow-up');
        summary.opened++;
        // Phase 6a producer: notify the assignee (edge-triggered, once per open).
        try {
          const { notifyUsers } = await import('./notify');
          if (a.telecallerId) {
            await notifyUsers([{
              employeeId: String(a.telecallerId), title: 'New follow-up assigned',
              body: title, entityType: 'core_action', entityId: id, actionId: id,
            }]);
          }
        } catch { /* never block projection */ }
      } else if (existing.assigneeId !== (a.telecallerId ?? null)) {
        await p.coreAction.update({ where: { id: existing.id }, data: { assigneeId: a.telecallerId ?? null, title, dueAt, regionId, updatedAt: nowIso() } });
        await writeAudit(p, existing.id, 'update', { reassignedTo: a.telecallerId ?? null }, 'core-projector: holder changed');
        summary.reassigned++;
        // Phase 6a producer: notify the new holder (edge-triggered).
        try {
          const { notifyUsers } = await import('./notify');
          if (a.telecallerId) {
            await notifyUsers([{
              employeeId: String(a.telecallerId), title: 'Follow-up reassigned to you',
              body: title, entityType: 'core_action', entityId: existing.id, actionId: existing.id,
            }]);
          }
        } catch { /* never block projection */ }
      } else summary.skipped++;
    }
  } catch (e: any) {
    summary.error = e?.message ?? 'projection failed';
    try { logger.warn({ err: summary.error }, 'projectEstimateFollowups failed (non-blocking)'); } catch { /* never throw */ }
  }
  return summary;
}

export interface SweepSummary {
  checked: number;
  due: number;
  error?: string;
}

/**
 * Log-only escalation sweep (Phase 2): finds OPEN actions past their
 * nextEscalationAt and records WOULD_ESCALATE job rows. The daily in-app digest
 * rides beside it; the log row is what keeps it once-per-day.
 */
export async function sweepEscalationsLogOnly(p: any, assigneeIds: string[], limit = 200): Promise<SweepSummary> {
  const out: SweepSummary = { checked: 0, due: 0 };
  try {
    if (!assigneeIds.length) return out;
    const now = nowIso().slice(0, 10); // dueAt may be day-only; day compare
    const actions: any[] = await p.coreAction.findMany({ where: { status: 'OPEN', assigneeId: { in: assigneeIds } }, take: limit });
    out.checked = actions.length;
    const due = actions.filter((a) => a.nextEscalationAt && String(a.nextEscalationAt).slice(0, 10) <= now);
    if (!due.length) return out;
    const recent: any[] = await p.coreSystemJob.findMany({ take: 200 }).catch(() => []);
    const logged = new Set(
      recent
        .filter((j) => j.key === 'escalation-sweep' && String(j.startedAt ?? '').slice(0, 10) === now)
        .map((j) => { try { return JSON.parse(String(j.detail ?? '{}')).actionId; } catch { return null; } })
        .filter(Boolean),
    );
    for (const a of due) {
      if (logged.has(a.id)) continue;
      await p.coreSystemJob.create({
        data: {
          id: newId(), key: 'escalation-sweep', status: 'WOULD_ESCALATE',
          startedAt: nowIso(), finishedAt: nowIso(),
          detail: JSON.stringify({ actionId: a.id, assigneeId: a.assigneeId, category: a.category, dueAt: a.dueAt, level: a.escalationLevel ?? 0 }),
        },
      });
      out.due++;
      // Phase 6a producer: overdue digest as a real in-app notification
      // (alongside the WOULD_ESCALATE log row — same once-per-day dedupe).
      try {
        const { notifyUsers } = await import('./notify');
        if (a.assigneeId) {
          await notifyUsers([{
            employeeId: String(a.assigneeId), title: 'Follow-up overdue',
            body: String(a.title ?? 'A follow-up is past its due date.'),
            entityType: 'core_action', entityId: a.id, actionId: a.id,
          }]);
        }
      } catch { /* never block the sweep */ }
    }
  } catch (e: any) {
    out.error = e?.message ?? 'sweep failed';
    try { logger.warn({ err: out.error }, 'sweepEscalationsLogOnly failed (non-blocking)'); } catch { /* never throw */ }
  }
  return out;
}

// ── P4: the rule-driven task producer ───────────────────────────────────────

export interface RuleTaskInput {
  category: string;
  title: string;
  entityType?: string | null;
  entityId?: string | null;
  assigneeId?: string | null;
  departmentId?: string | null;
  regionId?: string | null;
  dueAt?: string | null;
  priority?: string;
  /** Provenance: the ledger row that caused it and the rule that decided. */
  sourceEventId?: string | null;
  sourceRuleId?: string | null;
}

export interface RuleTaskResult {
  actionId: string;
  created: boolean;
}

const TASK_PRIORITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

/**
 * One OPEN task per (category, entityType, entityId) — the same convergence
 * contract as the estimate projector, so a replay converges instead of opening a
 * second task. `core_action_event('opened')` starts the lifecycle history, and
 * the note carries the ledger provenance (the sidecar holds it structurally).
 *
 * The caller is already idempotent at the delivery level (hlp_log_delivery), so
 * this is a second line of defence rather than the only one.
 */
export async function projectRuleTask(p: any, input: RuleTaskInput): Promise<RuleTaskResult> {
  const category = String(input.category || '').trim().slice(0, 60) || 'ops_task';
  const entityType = input.entityType ? String(input.entityType).slice(0, 60) : null;
  const entityId = input.entityId ? String(input.entityId).slice(0, 120) : null;
  if (entityId) {
    const existing: any = await p.coreAction
      .findFirst({ where: { category, status: 'OPEN', entityType, entityId } })
      .catch(() => null);
    if (existing) return { actionId: String(existing.id), created: false };
  }
  const id = newId();
  const wanted = String(input.priority || 'MEDIUM').toUpperCase();
  await p.coreAction.create({
    data: {
      id,
      category,
      title: String(input.title || category).slice(0, 200),
      entityType,
      entityId,
      assigneeId: input.assigneeId ? String(input.assigneeId) : null,
      departmentId: input.departmentId ? String(input.departmentId) : null,
      regionId: input.regionId ? String(input.regionId) : null,
      dueAt: input.dueAt || null,
      priority: TASK_PRIORITIES.has(wanted) ? wanted : 'MEDIUM',
      status: 'OPEN',
    },
  });
  await p.coreActionEvent
    .create({
      data: {
        id: newId(),
        actionId: id,
        eventType: 'opened',
        actorType: 'SYSTEM',
        actorId: input.sourceRuleId ?? null,
        note: input.sourceEventId ? `core_log:${input.sourceEventId}` : null,
      },
    })
    .catch(() => null);
  return { actionId: id, created: true };
}

// ── P4: the task lifecycle (OPEN → ACKNOWLEDGED → IN_PROGRESS → DONE) ───────

export type TaskStatus = 'OPEN' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE' | 'CANCELLED';

/**
 * Legal moves. `DONE`/`CANCELLED → OPEN` is the reopen; `BLOCKED → IN_PROGRESS`
 * is the unblock. Anything else is refused (409), so a task cannot jump from
 * done back into work by accident.
 */
const TASK_TRANSITIONS: Record<string, TaskStatus[]> = {
  OPEN: ['ACKNOWLEDGED', 'IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  ACKNOWLEDGED: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['DONE', 'BLOCKED', 'CANCELLED'],
  BLOCKED: ['IN_PROGRESS', 'CANCELLED'],
  DONE: ['OPEN'],
  CANCELLED: ['OPEN'],
};

const EVENT_OF: Record<string, string> = {
  OPEN: 'reopened',
  ACKNOWLEDGED: 'acknowledged',
  IN_PROGRESS: 'started',
  DONE: 'completed',
  BLOCKED: 'blocked',
  CANCELLED: 'cancelled',
};

export interface TaskTransitionInput {
  actionId: string;
  to: string;
  /** HR employee key (or auth id) of the actor, for the event trail. */
  by?: string | null;
  note?: string | null;
}

export interface TaskTransitionResult {
  ok: boolean;
  from: string;
  to: string;
  error?: string;
}

/**
 * Move one task. Returns `{ ok: false }` (never throws) for an illegal move or a
 * missing task — the route maps that to 409/404. The state change and its
 * `core_action_event` are written here because `core_action*` are core tables.
 */
export async function transitionTask(p: any, input: TaskTransitionInput): Promise<TaskTransitionResult> {
  const to = String(input.to ?? '').toUpperCase();
  const action: any = await p.coreAction.findUnique({ where: { id: String(input.actionId) } }).catch(() => null);
  if (!action) return { ok: false, from: '', to, error: 'no such task' };
  const from = String(action.status ?? 'OPEN').toUpperCase();
  const allowed = TASK_TRANSITIONS[from];
  if (!allowed || !allowed.includes(to as TaskStatus)) return { ok: false, from, to, error: `cannot move ${from} → ${to}` };
  const now = nowIso();
  const data: any = { status: to, updatedAt: now };
  if (to === 'DONE') {
    data.completedAt = now;
    data.completedBy = input.by ?? null;
  }
  if (to === 'OPEN') {
    data.completedAt = null;
    data.completedBy = null;
  }
  await p.coreAction.update({ where: { id: action.id }, data });
  await p.coreActionEvent
    .create({
      data: {
        id: newId(),
        actionId: action.id,
        eventType: EVENT_OF[to] ?? to.toLowerCase(),
        actorType: 'EMPLOYEE',
        actorId: input.by ?? null,
        note: input.note ? String(input.note).slice(0, 300) : null,
      },
    })
    .catch(() => null);
  return { ok: true, from, to };
}
