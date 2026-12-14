// accounts/audit.ts — core_log writes for Accounts (tasks + dispatch cash).
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (accounts.*). Best-effort (writeLog): the row already committed.
import { writeLog, type EventSource } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export async function logAccounts(a: {
  entityType: 'task' | 'cash';
  entityId: string;
  eventType: 'accounts.task_logged' | 'accounts.cash_posted' | 'accounts.cash_updated' | 'accounts.cash_voided';
  refLabel?: string;
  refId?: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
  from?: string;
  to?: string;
  changes?: Record<string, unknown>;
}): Promise<void> {
  await writeLog(getD1Database(), {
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
  });
}
