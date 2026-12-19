// field-reporting/audit.ts — core_log entries for field-visit reports.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (fieldvisit.*). `fieldVisitEntry` returns the entry so a draft write can commit
// it in the SAME batch as the row; `logFieldVisit` stays the best-effort writer.
// The raw form payload stays in FieldReportDraft; the log records the lifecycle.
import { writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export type FieldVisitEventType =
  | 'fieldvisit.received' | 'fieldvisit.reviewed' | 'fieldvisit.confirmed' | 'fieldvisit.discarded'
  | 'fieldvisit.checked_in' | 'fieldvisit.checked_out';

export interface FieldVisitLogInput {
  draftId: string;
  customerId?: string;
  sourceLabel?: string;
  eventType: FieldVisitEventType;
  actorName?: string;
  source?: EventSource;
  note?: string;
}

/** The ONE place a field-visit event's core_log entry is shaped. */
export function fieldVisitEntry(a: FieldVisitLogInput): LogEntry {
  return {
    domain: 'fieldvisit',
    entityType: 'field_report',
    entityId: String(a.draftId),
    refId: a.customerId ? String(a.customerId) : null,
    refLabel: String(a.sourceLabel ?? ''),
    action: String(a.eventType).split('.')[1],
    eventType: a.eventType,
    actorName: String(a.actorName ?? ''),
    actorType: a.actorName ? 'USER' : 'SYSTEM',
    source: a.source ?? 'API',
    note: a.note ? String(a.note).slice(0, 1000) : null,
    correlationId: a.customerId ? String(a.customerId) : String(a.draftId),
  };
}

/** Best-effort standalone write (never throws). Prefer fieldVisitEntry + commit. */
export async function logFieldVisit(a: FieldVisitLogInput): Promise<void> {
  await writeLog(getD1Database(), fieldVisitEntry(a));
}