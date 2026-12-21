// crm/audit.ts — core_log entries for the dispatch floor (Sales Orders).
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (order.*). `orderEventEntry` returns the entry so a floor mutation can commit it
// in the SAME batch as the rows it describes; `logOrderEvent` stays the
// best-effort writer for the single-write paths.
import { writeLog, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';
import { istToday } from './types';
import type { EventKind } from './types';

/** EventKind → catalogue key (shared/audit-catalog.ts, order.*). Unknown kinds
 *  keep an empty eventType (they still have their free-text action). */
export const ORDER_EVENT: Record<string, string> = {
  create: 'order.created',
  schedule: 'order.scheduled',
  reschedule: 'order.rescheduled',
  dispatch: 'order.dispatched',
  partial_dispatch: 'order.dispatched',
  amend: 'order.amended',
  item_amended: 'order.amended',
  item_cancelled: 'order.item_cancelled',
  item_removed: 'order.item_removed',
  packaging_updated: 'order.packaging_updated',
};

export interface OrderEventInput {
  soId: string;
  soNumber: string;
  kind: EventKind;
  itemId?: string | null;
  fromDate?: string | null;
  toDate?: string | null;
  reason?: string | null;
  actor?: string | null;
  qty?: number | null;
  day?: string;
}

/** The ONE place a dispatch-floor event's core_log entry is shaped. */
export function orderEventEntry(a: OrderEventInput): LogEntry {
  return {
    domain: 'crm-dispatch',
    entityType: 'sales_order',
    entityId: String(a.soId),
    refLabel: String(a.soNumber || ''),
    refId: a.itemId ?? null,
    action: String(a.kind),
    // The catalogue key for this kind, so the audit explorer can group/read
    // events instead of printing the raw kind.
    eventType: ORDER_EVENT[String(a.kind)] || '',
    fromValue: a.fromDate ?? null,
    toValue: a.toDate ?? null,
    note: a.reason ?? null,
    actorName: a.actor || '',
    qty: a.qty ?? null,
    day: a.day || istToday(),
  };
}

/** Best-effort standalone write (never throws). Prefer orderEventEntry + commitWith. */
export async function logOrderEvent(a: OrderEventInput): Promise<void> {
  await writeLog(getD1Database(), orderEventEntry(a));
}
