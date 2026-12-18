// modules/ops/overdue.ts — the time-only "this task is past its clock" producer
// (§4). Replaces the Phase-2 log-only placeholder rows in the old system-job
// sidecar: an overdue task is now a real `core_log` event (`task.overdue`, domain
// `signal`), emitted once per task per IST day through the ledger's own
// `eventId` dedupe (INSERT OR IGNORE on `ux_core_log_eventId`). The cron drain
// then runs it through the SAME rule engine as every other event, so a rule can
// own the outcome. The default assignee digest rides on the same emission.
//
// The event id is deterministic (`task.overdue:<actionId>:<day>`), so it is both
// the primary key and the delivery key — an inline dispatch and the cron drain
// can never double-process it.
import { logger } from '../../shared/logger';
import { getD1Database } from '../../shared/prisma-d1';
import { logStatement, type LogEntry } from '../../shared/core-log';
import { notifyUsers } from '../core/notify';

export interface OverdueSummary {
  checked: number;
  due: number;
  emitted: number;
  error?: string;
}

/** The IST day — the plan runs on IST dates, not the UTC day. */
export function istToday(now: number = Date.now()): string {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10);
}

/**
 * Scan OPEN tasks whose `nextEscalationAt` is due and emit one ledger event per
 * task per day. Never throws — a time-only sweep must not fail the caller.
 */
export async function sweepOverdue(
  p: any,
  assigneeIds: string[] = [],
  limit = 200,
  db: any = getD1Database(),
): Promise<OverdueSummary> {
  const out: OverdueSummary = { checked: 0, due: 0, emitted: 0 };
  try {
    if (!db?.prepare) return out;
    const today = istToday();
    const where: Record<string, unknown> = { status: 'OPEN' };
    const ids = (assigneeIds ?? []).map((x) => String(x || '').trim()).filter(Boolean);
    if (ids.length) where.assigneeId = { in: ids };
    const actions: any[] = await p.coreAction.findMany({ where, take: limit });
    out.checked = actions.length;
    const due = actions.filter((a) => a.nextEscalationAt && String(a.nextEscalationAt).slice(0, 10) <= today);
    out.due = due.length;
    for (const a of due) {
      const eventId = `task.overdue:${a.id}:${today}`;
      const entry: LogEntry = {
        id: eventId,
        domain: 'signal',
        eventType: 'task.overdue',
        entityType: 'core_action',
        entityId: String(a.id),
        action: 'overdue',
        actorType: 'SYSTEM',
        source: 'SYSTEM',
        refLabel: String(a.title ?? '').slice(0, 120),
        changes: {
          category: a.category ?? null,
          assigneeId: a.assigneeId ?? null,
          dueAt: a.dueAt ?? null,
          level: Number(a.escalationLevel ?? 0),
        },
        eventId,
      };
      // INSERT OR IGNORE: 0 changes means today's event already exists.
      const res: any = await logStatement(db, entry).run();
      if (Number(res?.meta?.changes ?? 0) <= 0) continue;
      out.emitted++;
      try {
        if (a.assigneeId) {
          await notifyUsers([{
            employeeId: String(a.assigneeId),
            title: 'Follow-up overdue',
            body: String(a.title ?? 'A follow-up is past its due date.'),
            entityType: 'core_action',
            entityId: a.id,
            actionId: a.id,
          }]);
        }
      } catch {
        /* the default digest is best-effort; a rule outcome replaces it later */
      }
    }
  } catch (e: any) {
    out.error = e?.message ?? 'overdue sweep failed';
    try {
      logger.warn({ err: out.error }, 'sweepOverdue failed (non-blocking)');
    } catch {
      /* never throw */
    }
  }
  return out;
}