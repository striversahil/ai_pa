// stock/audit.ts — core_log writes for stock movements.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (stock.*). Best-effort (writeLog): the movement already committed in its own
// db.batch() with the balance/item cache updates.
import { writeLog, type EventSource } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export async function logStock(a: {
  movementId: string;
  itemId?: string;
  sku?: string;
  kind?: string;
  qty?: number;
  eventType: 'stock.moved' | 'stock.approved' | 'stock.voided';
  actorName?: string;
  source?: EventSource;
  note?: string;
  day?: string;
}): Promise<void> {
  await writeLog(getD1Database(), {
    domain: 'stock',
    entityType: 'stock_movement',
    entityId: String(a.movementId),
    refId: a.itemId ? String(a.itemId) : null,
    refLabel: String(a.sku ?? ''),
    action: String(a.eventType).split('.')[1],
    eventType: a.eventType,
    actorName: String(a.actorName ?? ''),
    actorType: a.actorName ? 'USER' : 'SYSTEM',
    source: a.source ?? 'UI',
    note: a.note ? String(a.note).slice(0, 500) : null,
    qty: Number.isFinite(Number(a.qty)) ? Number(a.qty) : null,
    changes: a.kind ? { kind: a.kind } : {},
    day: a.day || undefined,
    correlationId: a.itemId ? String(a.itemId) : String(a.movementId),
  });
}
