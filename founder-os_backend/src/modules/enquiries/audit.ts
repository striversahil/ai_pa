// enquiries/audit.ts — core_log writes for the enquiry lifecycle.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (enquiry.*). Called from the enquiry route handlers (create/update/delete/conclude)
// where the actor is known. Best-effort: writeLog never throws, so an audit hiccup
// never fails a save.
import { writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export interface EnquiryLogInput {
  enquiryId: string;
  enquiryNumber?: string;
  eventType: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
  from?: string;
  to?: string;
}

export function enquiryLogEntry(a: EnquiryLogInput): LogEntry {
  return {
    domain: 'enquiry',
    entityType: 'enquiry',
    entityId: String(a.enquiryId),
    refLabel: String(a.enquiryNumber ?? ''),
    action: String(a.eventType).split('.')[1] ?? a.eventType,
    eventType: a.eventType,
    actorName: String(a.actorName ?? ''),
    actorType: a.actorName ? 'USER' : 'SYSTEM',
    source: a.source ?? 'UI',
    fromValue: a.from ?? null,
    toValue: a.to ?? null,
    note: a.note ?? null,
    correlationId: String(a.enquiryId),
  };
}

export async function logEnquiry(a: EnquiryLogInput): Promise<void> {
  await writeLog(getD1Database(), enquiryLogEntry(a));
}
