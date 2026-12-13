// field-reporting/audit.ts — core_log writes for field-visit reports.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (fieldvisit.*). The raw form payload stays in FieldReportDraft; the log records
// the lifecycle + who decided. Best-effort.
import { writeLog, type EventSource } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export async function logFieldVisit(a: {
  draftId: string;
  customerId?: string;
  sourceLabel?: string;
  eventType: 'fieldvisit.received' | 'fieldvisit.reviewed' | 'fieldvisit.confirmed' | 'fieldvisit.discarded';
  actorName?: string;
  source?: EventSource;
  note?: string;
}): Promise<void> {
  await writeLog(getD1Database(), {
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
  });
}
