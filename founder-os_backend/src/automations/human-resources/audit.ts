// human-resources/audit.ts — core_log writes for HR.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (hr.*). Best-effort (writeLog): the HR row already committed via the shim.
import { writeLog, type EventSource } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export async function logHr(a: {
  entityType: string;
  entityId: string;
  eventType:
    | 'hr.leave_requested' | 'hr.leave_decided' | 'hr.attendance_marked'
    | 'hr.task_completed' | 'hr.expense_posted' | 'hr.member_saved';
  refLabel?: string;
  refId?: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
  from?: string;
  to?: string;
}): Promise<void> {
  await writeLog(getD1Database(), {
    domain: 'hr',
    entityType: String(a.entityType),
    entityId: String(a.entityId),
    refId: a.refId ? String(a.refId) : null,
    refLabel: String(a.refLabel ?? ''),
    action: String(a.eventType).split('.')[1],
    eventType: a.eventType,
    actorName: String(a.actorName ?? ''),
    actorType: a.actorName ? 'USER' : 'SYSTEM',
    source: a.source ?? 'UI',
    note: a.note ? String(a.note).slice(0, 1000) : null,
    fromValue: a.from ?? null,
    toValue: a.to ?? null,
  });
}

/** Employee master create/edit — one audit row (hr.member_saved). */
export function logMemberSaved(row: any, mode: 'created' | 'updated'): Promise<void> {
  return logHr({ entityType: 'member', entityId: String(row?.id ?? ''), refLabel: String(row?.name ?? ''), eventType: 'hr.member_saved', to: mode });
}

/** Office expense booked — one audit row (hr.expense_posted). */
export function logExpensePosted(row: any, actor: string | null): Promise<void> {
  return logHr({ entityType: 'expense', entityId: String(row?.id ?? ''), refLabel: String(row?.note ?? ''), eventType: 'hr.expense_posted', actorName: actor ?? undefined, note: String(row?.note ?? '') || undefined });
}
