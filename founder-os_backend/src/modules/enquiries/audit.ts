import { logInBatch, writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export interface EnquiryLogInput {
  enquiryId: string;
  enquiryNumber?: string;
  eventType: string;
  actorName?: string;
  actorId?: string;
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
    actorId: a.actorId,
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

export type AuditActor = {actorName: string; actorId?: string};
export function saveFacts(before: any, after: any) {
  const old = new Set((before?.items ?? []).map((i:any) => i.lineId).filter(Boolean));
  const added = (after.items ?? []).filter((i:any) => i.lineId && !old.has(i.lineId) && !i.rates?.length);
  return {
    previousStatus: before?.rateStatus ?? null, rateStatus: after.rateStatus,
    addedUnquoted: added.length, lineIds: added.map((i:any) => i.lineId),
    submitted: !!after.procurementSubmittedAt, revision: !!after.sentRevisionAt,
    version: after.updatedAt,
  };
}

export function commitEnquiryInsert(db: D1Database, insert: D1PreparedStatement, entry: LogEntry) {
  return db.batch(logInBatch(db, [insert], entry));
}
