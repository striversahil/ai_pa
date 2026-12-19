// human-resources/audit.ts — core_log writes for HR.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (hr.*). Best-effort (writeLog): the HR row already committed via the shim.
import { writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export type HrEventType =
  | 'hr.leave_requested' | 'hr.leave_decided' | 'hr.attendance_marked' | 'hr.attendance_adjusted'
  | 'hr.task_completed' | 'hr.expense_posted' | 'hr.member_saved'
  | 'hr.utility_contact_saved' | 'hr.utility_contact_removed'
  | 'hr.cleaning_task_saved' | 'hr.cleaning_task_removed' | 'hr.cleaning_marked';

export interface HrLogInput {
  entityType: string;
  entityId: string;
  eventType: HrEventType;
  refLabel?: string;
  refId?: string;
  actorName?: string;
  actorId?: string;
  source?: EventSource;
  note?: string;
  from?: string;
  to?: string;
}

/** The ONE place an HR event's core_log entry is shaped. */
export function hrEntry(a: HrLogInput): LogEntry {
  const actorName = String(a.actorName ?? '');
  return {
    domain: 'hr',
    entityType: String(a.entityType),
    entityId: String(a.entityId),
    refId: a.refId ? String(a.refId) : null,
    refLabel: String(a.refLabel ?? ''),
    action: String(a.eventType).split('.')[1],
    eventType: a.eventType,
    actorId: a.actorId ? String(a.actorId) : undefined,
    actorName,
    actorType: actorName || a.actorId ? 'USER' : 'SYSTEM',
    source: a.source ?? 'UI',
    note: a.note ? String(a.note).slice(0, 1000) : null,
    fromValue: a.from ?? null,
    toValue: a.to ?? null,
  };
}

/** Best-effort standalone write (never throws). Prefer hrEntry + commitWith. */
export async function logHr(a: HrLogInput): Promise<void> {
  await writeLog(getD1Database(), hrEntry(a));
}

/** Employee master create/edit — one audit row (hr.member_saved). */
export function logMemberSaved(row: any, mode: 'created' | 'updated'): Promise<void> {
  return logHr({ entityType: 'member', entityId: String(row?.id ?? ''), refLabel: String(row?.name ?? ''), eventType: 'hr.member_saved', to: mode });
}

/** Office expense booked — one audit row (hr.expense_posted). */
export function logExpensePosted(row: any, actor: string | null): Promise<void> {
  return logHr({ entityType: 'expense', entityId: String(row?.id ?? ''), refLabel: String(row?.note ?? ''), eventType: 'hr.expense_posted', actorName: actor ?? undefined, note: String(row?.note ?? '') || undefined });
}
