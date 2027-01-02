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
import { kolkataDayStartUtc, kolkataDayString } from '../../shared/ist-time';
import { overdueDigest } from '../workflows/ops';

export interface OverdueSummary {
  checked: number;
  due: number;
  emitted: number;
  error?: string;
}

/** The IST day — the plan runs on IST dates, not the UTC day. */
export function istToday(now: number = Date.now()): string {
  return kolkataDayString(new Date(now));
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
    const now = new Date(), today = istToday(+now);
    const tomorrow = new Date(+kolkataDayStartUtc(now) + 86400000);
    const where: Record<string, unknown> = { status: 'OPEN', nextEscalationAt: { lt: tomorrow } };
    const ids = (assigneeIds ?? []).map((x) => String(x || '').trim()).filter(Boolean);
    if (ids.length) where.assigneeId = { in: ids };
    // A full first page of already-emitted tasks must not hide later tasks.
    // Page by stable ID and check ledger keys in bulk before spending the
    // delivery budget. INSERT OR IGNORE below remains the concurrency fence.
    const due: any[] = [];
    while (due.length < limit) {
      const actions: any[] = await p.coreAction.findMany({ where, orderBy: { id: 'asc' }, take: limit });
      out.checked += actions.length;
      // D1 hydrates this field as a Date. Its display string is not sortable.
      const ready = actions.filter((a) => a.nextEscalationAt && +new Date(a.nextEscalationAt) < +tomorrow);
      if (actions.length < limit) {
        due.push(...ready.slice(0, limit - due.length));
        break;
      }
      const keys = ready.map(a => `task.overdue:${a.id}:${today}`);
      const seen = await db.prepare('SELECT id FROM core_log WHERE id IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(keys)).all();
      const emitted = new Set(seen.results.map((r: { id: string }) => r.id));
      due.push(...ready.filter((_, i) => !emitted.has(keys[i])).slice(0, limit - due.length));
      where.id = { gt: actions[actions.length - 1].id };
    }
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
          await overdueDigest(db,a,eventId);
        }
      } catch {
        out.error='Review overdue notification delivery';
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
