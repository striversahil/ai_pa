// enquiry-threads/audit.ts — core_log writes for query threads.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (thread.*). The message bodies + attachments stay in EnquiryThread (desk
// visibility); the log records only the lifecycle fact. Best-effort.
import { writeLog, type EventSource } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export async function logThread(a: {
  threadId: string;
  enquiryId: string;
  itemName?: string;
  category?: string | null;
  eventType: 'thread.opened' | 'thread.replied' | 'thread.resolved' | 'thread.reopened';
  actorName?: string;
  source?: EventSource;
  note?: string;
}): Promise<void> {
  await writeLog(getD1Database(), {
    domain: 'thread',
    entityType: 'thread',
    entityId: String(a.threadId),
    refId: String(a.enquiryId),
    refLabel: String(a.itemName ?? ''),
    action: String(a.eventType).split('.')[1],
    eventType: a.eventType,
    actorName: String(a.actorName ?? ''),
    actorType: a.actorName ? 'USER' : 'SYSTEM',
    source: a.source ?? 'UI',
    note: a.note ? String(a.note).slice(0, 2000) : null,
    changes: a.category ? { category: a.category } : {},
    correlationId: String(a.enquiryId),
  });
}
