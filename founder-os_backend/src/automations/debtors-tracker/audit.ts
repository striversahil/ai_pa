// debtors-tracker/audit.ts — core_log writes for the debtor book.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (debtor.*). Best-effort (writeLog): the batch already committed its rows.
import { writeLog, type EventSource } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export async function logDebtor(a: {
  entityType: 'import' | 'customer';
  entityId: string;
  eventType: 'debtor.imported' | 'debtor.situation_changed';
  refLabel?: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
  changes?: Record<string, unknown>;
}): Promise<void> {
  await writeLog(getD1Database(), {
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
  });
}
