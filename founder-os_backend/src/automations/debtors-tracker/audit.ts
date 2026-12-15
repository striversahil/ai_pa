// debtors-tracker/audit.ts — core_log entries for the debtor book.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (debtor.*). `debtorEntry` returns the entry so a situation write can commit it
// in the SAME atomic batch as the row; `logDebtor` stays the best-effort writer.
import { writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export type DebtorEventType = 'debtor.imported' | 'debtor.situation_changed';

export interface DebtorLogInput {
  entityType: 'import' | 'customer';
  entityId: string;
  eventType: DebtorEventType;
  refLabel?: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
  changes?: Record<string, unknown>;
}

/** The ONE place a debtor event's core_log entry is shaped. */
export function debtorEntry(a: DebtorLogInput): LogEntry {
  return {
    domain: 'debtor',
    entityType: String(a.entityType),
    entityId: String(a.entityId),
    refLabel: String(a.refLabel ?? ''),
    action: String(a.eventType).split('.')[1],
    eventType: a.eventType,
    actorName: String(a.actorName ?? ''),
    actorType: a.actorName ? 'USER' : 'SYSTEM',
    source: a.source ?? 'UI',
    note: a.note ? String(a.note).slice(0, 1000) : null,
    changes: a.changes ?? {},
  };
}

/** Best-effort standalone write (never throws). Prefer debtorEntry + commitWith. */
export async function logDebtor(a: DebtorLogInput): Promise<void> {
  await writeLog(getD1Database(), debtorEntry(a));
}
