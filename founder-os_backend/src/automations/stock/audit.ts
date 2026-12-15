// stock/audit.ts — core_log entries for stock movements.
//
// One home for the domain's LogEntry shape; catalogue keys live in
// shared/audit-catalog.ts (stock.*). `stockEntry` returns the entry so a write
// path can put it in the SAME atomic batch as the movement (commitWith), while
// `logStock` stays available as the best-effort standalone writer for callers
// that cannot batch (dual-runtime / no D1 binding).
import { writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export type StockEventType = 'stock.moved' | 'stock.approved' | 'stock.voided';

export interface StockLogInput {
  movementId: string;
  itemId?: string;
  sku?: string;
  kind?: string;
  qty?: number;
  eventType: StockEventType;
  actorName?: string;
  actorId?: string;
  source?: EventSource;
  note?: string;
  day?: string;
}

/** The ONE place a stock movement's core_log entry is shaped. */
export function stockEntry(a: StockLogInput): LogEntry {
  const actorName = String(a.actorName ?? '');
  const actorId = String(a.actorId ?? '');
  return {
    domain: 'stock',
    entityType: 'stock_movement',
    entityId: String(a.movementId),
    refId: a.itemId ? String(a.itemId) : null,
    refLabel: String(a.sku ?? ''),
    action: String(a.eventType).split('.')[1],
    eventType: a.eventType,
    actorId: actorId || undefined,
    actorName,
    actorType: actorName || actorId ? 'USER' : 'SYSTEM',
    source: a.source ?? 'UI',
    note: a.note ? String(a.note).slice(0, 500) : null,
    qty: Number.isFinite(Number(a.qty)) ? Number(a.qty) : null,
    changes: a.kind ? { kind: a.kind } : {},
    day: a.day || undefined,
    correlationId: a.itemId ? String(a.itemId) : String(a.movementId),
    // Stable business identity: a retried write with the same movement converges.
    eventId: `${a.eventType}:${a.movementId}`,
  };
}

/** Best-effort standalone write (never throws). Prefer stockEntry + commitWith. */
export async function logStock(a: StockLogInput): Promise<void> {
  await writeLog(getD1Database(), stockEntry(a));
}