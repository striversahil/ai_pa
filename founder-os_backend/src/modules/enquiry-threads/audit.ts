// enquiry-threads/audit.ts — core_log entries for query threads.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (thread.*). `threadEntry` returns the entry so the service can commit it in the
// SAME atomic batch as the thread write; `logThread` stays the best-effort
// standalone writer. The message bodies stay in EnquiryThread (desk visibility);
// the log records only the lifecycle fact.
import { writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export type ThreadEventType = 'thread.opened' | 'thread.replied' | 'thread.resolved' | 'thread.reopened';

export interface ThreadLogInput {
  threadId: string;
  enquiryId: string;
  itemName?: string;
  category?: string | null;
  eventType: ThreadEventType;
  actorName?: string;
  source?: EventSource;
  note?: string;
}

/** The ONE place a thread event's core_log entry is shaped. */
export function threadEntry(a: ThreadLogInput): LogEntry {
  return {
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
  };
}

/** Best-effort standalone write (never throws). Prefer threadEntry + commitWith. */
export async function logThread(a: ThreadLogInput): Promise<void> {
  await writeLog(getD1Database(), threadEntry(a));
}