// accounts/audit.ts — core_log entries for Accounts (tasks + dispatch cash).
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (accounts.*). `accountsEntry` returns the entry so a cash write can commit it in
// the SAME atomic batch as the ledger row; `logAccounts` stays the best-effort
// standalone writer.
import { writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export type AccountsEventType =
  | 'accounts.task_logged' | 'accounts.cash_posted' | 'accounts.cash_updated' | 'accounts.cash_voided';

export interface AccountsLogInput {
  entityType: 'task' | 'cash';
  entityId: string;
  eventType: AccountsEventType;
  refLabel?: string;
  refId?: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
  from?: string;
  to?: string;
  changes?: Record<string, unknown>;
}

/** The ONE place an Accounts event's core_log entry is shaped. */
export function accountsEntry(a: AccountsLogInput): LogEntry {
  return {
    domain: 'accounts',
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
    changes: a.changes ?? {},
  };
}

/** Best-effort standalone write (never throws). Prefer accountsEntry + commitWith. */
export async function logAccounts(a: AccountsLogInput): Promise<void> {
  await writeLog(getD1Database(), accountsEntry(a));
}