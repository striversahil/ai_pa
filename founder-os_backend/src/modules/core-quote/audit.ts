// core-quote/audit.ts — core_log writes for Sales → Quotation (core_quote).
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (quote.*). Most writes are best-effort (writeLog). The Accept path that creates
// the Sales Order builds its entries here but writes them LOG-FIRST into the SO
// batch in accept.ts, so the order rows and their audit rows commit together.
import { listLogs, writeLog, type LogEntry, type EventSource, type LogRow } from '../../shared/core-log';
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
  changes?: Record<string, unknown>;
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
  changes?: Record<string, unknown>;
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
    changes: a.changes ?? {},
  };
}

/** One quotation's own audit trail (core_log, domain 'quote'), newest first. */
export async function listQuoteAudit(quoteId: string): Promise<LogRow[]> {
  const id = String(quoteId ?? '').trim();
  if (!id) return [];
  return listLogs(getD1Database(), { domain: 'quote', entityId: id, limit: 100 });
}
