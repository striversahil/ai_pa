// core-quote/audit.ts — core_log writes for Sales → Quotation (core_quote).
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (quote.*). Most writes are best-effort (writeLog); the Accept path that creates
// a Sales Order rides logInBatch so the SO and its audit row commit together
// (quote.accepted is a critical mutation).
import { logInBatch, writeLog, type LogEntry, type EventSource } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export async function logQuote(a: {
  quoteId: string;
  quoteNo?: string;
  eventType: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
  from?: string;
  to?: string;
  correlationId?: string;
}): Promise<void> {
  await writeLog(getD1Database(), buildQuoteEntry(a));
}

export function buildQuoteEntry(a: {
  quoteId: string;
  quoteNo?: string;
  eventType: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
  from?: string;
  to?: string;
  correlationId?: string;
}): LogEntry {
  return {
    domain: 'quote',
    entityType: 'quotation',
    entityId: String(a.quoteId),
    refLabel: String(a.quoteNo ?? ''),
    action: String(a.eventType).split('.')[1] ?? a.eventType,
    eventType: a.eventType,
    actorName: String(a.actorName ?? ''),
    actorType: a.actorName ? 'USER' : 'SYSTEM',
    source: a.source ?? 'UI',
    fromValue: a.from ?? null,
    toValue: a.to ?? null,
    note: a.note ?? null,
    correlationId: a.correlationId ?? String(a.quoteId),
  };
}

/** Append the quotation's audit rows to an existing D1 batch (atomic Accept). */
export function quoteEntriesInBatch(
  db: D1Database,
  stmts: D1PreparedStatement[],
  entries: LogEntry[],
): D1PreparedStatement[] {
  return entries.reduce((acc, e) => logInBatch(db, acc, e), stmts);
}
