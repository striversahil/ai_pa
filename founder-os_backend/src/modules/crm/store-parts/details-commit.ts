// details-commit.ts — persistence half of the dispatch "Edit Details" save.
//
// Kept apart from details-io.ts so both stay inside the 400-line module rule:
// the orchestrator decides WHAT changes, this file writes it (one log-first
// db.batch) and shapes the stored rows it reads back.
import { prisma } from '../../../shared/prisma';
import { getD1Database } from '../../../shared/prisma-d1';
import { commitWith } from '../../../shared/commit';
import { orderEventEntry } from '../audit';
import type { OrderEventInput } from '../audit';
import { iso, num, str } from './pure';
import type { ItemState, Lifecycle } from '../types';
import type { AmendAdd, AmendDescription, AmendGst, AmendQtyChange, AmendRate, AmendRemove, AmendRename, AmendUnit, DetailsHeaderPatch, ItemLike } from '../scheduling';

export interface AmendDetailsArgs {
  idOrSo: string;
  qtyChanges?: AmendQtyChange[];
  nameChanges?: AmendRename[];
  descriptionChanges?: AmendDescription[];
  unitChanges?: AmendUnit[];
  rateChanges?: AmendRate[];
  gstChanges?: AmendGst[];
  removals?: AmendRemove[];
  additions?: AmendAdd[];
  header?: DetailsHeaderPatch | null;
  reason?: string | null;
  actor?: string | null;
  today?: string;
}

export interface AmendDetailsResult { order: any; lifecycle: Lifecycle; }

/** The header as the validator and computeTotals read it. */
export function headerOf(row: any, patch?: DetailsHeaderPatch | null) {
  const base = {
    txDiscountMode: str(row?.txDiscountMode) || 'before_tax',
    txDiscountKind: str(row?.txDiscountKind) || 'pct',
    txDiscountValue: num(row?.txDiscountValue),
    shippingCharge: num(row?.shippingCharge),
    shippingGstPct: num(row?.shippingGstPct),
    roundOff: num(row?.roundOff),
    notes: str(row?.notes),
    terms: str(row?.terms),
  };
  return patch ? { ...base, ...patch } : base;
}

export function itemLite(row: any): ItemLike {
  return {
    id: str(row.id),
    kind: str(row.kind) === 'section' ? 'section' : 'item',
    dispatchState: str(row.dispatchState) as ItemState,
    tentativeDispatchDate: row.tentativeDispatchDate ? str(row.tentativeDispatchDate).slice(0, 10) : null,
    delayReason: row.delayReason ?? null,
    qty: num(row.qty),
    amendedQty: row.amendedQty ?? null,
    unit: str(row.unit),
    amendedUnit: row.amendedUnit ?? null,
    rate: num(row.rate),
    amendedRate: row.amendedRate ?? null,
    gstPct: num(row.gstPct),
    amendedGstPct: row.amendedGstPct ?? null,
    dispatchedQty: num(row.dispatchedQty),
    removedAt: row.removedAt ? iso(row.removedAt) : null,
    name: str(row.name),
    amendedName: row.amendedName ?? null,
    description: str(row.description),
    amendedDescription: row.amendedDescription ?? null,
    isLocalAdded: !!row.isLocalAdded,
  } as ItemLike;
}

/**
 * The one batch: line updates + new lines + the order header, LOG-FIRST so a
 * money change can never exist without its audit row. Outside D1 (frozen
 * Express runtime) it falls back to the shim's per-row writes.
 */
export async function commitDetails(
  updates: Array<{ id: string; data: Record<string, unknown> }>,
  additions: Array<{ data: Record<string, unknown> }>,
  orderData: Record<string, unknown> | null,
  soId: string,
  entries: OrderEventInput[],
): Promise<void> {
  const db = getD1Database();
  const itemModel: any = (prisma as any).crmSoItem;
  const orderModel: any = (prisma as any).crmSalesOrder;
  const batched =
    !!db &&
    typeof itemModel?.updateStatement === 'function' &&
    typeof itemModel?.createStatement === 'function' &&
    typeof orderModel?.updateStatement === 'function' &&
    entries.length > 0;
  if (batched) {
    const stmts: any[] = [];
    for (const u of updates) {
      const s = itemModel.updateStatement({ where: { id: u.id }, data: u.data });
      stmts.push(db.prepare(s.sql).bind(...s.params));
    }
    for (const a of additions) {
      const s = itemModel.createStatement({ data: a.data });
      stmts.push(db.prepare(s.sql).bind(...s.params));
    }
    if (orderData) {
      const s = orderModel.updateStatement({ where: { id: soId }, data: orderData });
      stmts.push(db.prepare(s.sql).bind(...s.params));
    }
    await commitWith({ DB: db }, entries.map(orderEventEntry), stmts, {});
    return;
  }
  for (const u of updates) await prisma.crmSoItem.update({ where: { id: u.id }, data: u.data as any });
  for (const a of additions) await prisma.crmSoItem.create({ data: a.data as any });
  if (orderData) await prisma.crmSalesOrder.update({ where: { id: soId }, data: orderData as any });
  const { logOrderEvent } = await import('../audit');
  for (const e of entries) await logOrderEvent(e).catch(() => {});
}

export async function getOrderSafe(id: string): Promise<any> {
  const { getOrder } = await import('./io');
  return getOrder(id);
}