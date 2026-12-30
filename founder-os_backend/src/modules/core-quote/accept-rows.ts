// modules/core-quote/accept-rows.ts — pure half of Accept (sync, no I/O):
// the guard before an SO is created and the CRM rows one accepted quotation
// becomes. accept.ts owns the claim → batch → stamp sequence. Guard
// core-quote-accept-so.
import { canTransition, httpError, round2 } from './pure';
import { isChargeLine } from '../crm/store-parts/pure';
import { resolveDispatchSelection, DISPATCH_REMARKS_MAX } from '../../shared/dispatch-config';
import type { CoreQuote, CoreQuoteItem } from './types';

/** Refuse an SO that could never be dispatched. */
export function assertAcceptable(q: Pick<CoreQuote, 'status'>, items: Array<Pick<CoreQuoteItem, 'qty' | 'rate' | 'name' | 'kind'>>): void {
  if (!canTransition(q.status, 'accept')) throw httpError(`A ${q.status} quotation cannot be accepted`, 409);
  const priced = items.filter((it) => it.kind !== 'section');
  if (!priced.length) throw httpError('Add at least one item before accepting', 400);
  const bad = priced.find((it) => !(Number(it.qty) > 0) || !(Number(it.rate) >= 0));
  if (bad) throw httpError(`Item "${bad.name}" needs a qty above 0 and a rate`, 400);
}

/** Accept is a hand-off to the dispatch floor: the sales team must leave the
 *  reference number, a payment note and a nested Transport & Delivery
 *  category + method. Remarks are optional. Trimmed; missing/invalid refused. */
export function assertDispatchContext(
  note: unknown,
  refNo: unknown,
  category?: unknown,
  method?: unknown,
  remarks?: unknown,
): { note: string; refNo: string; dispatchCategory: string; dispatchMethod: string; dispatchRemarks: string } {
  const n = String(note ?? '').trim().slice(0, 500);
  const r = String(refNo ?? '').trim().slice(0, 120);
  if (!n) throw httpError('A payment note is required before accepting', 400);
  if (!r) throw httpError('A reference number is required before accepting', 400);
  const catRaw = String(category ?? '').trim();
  if (!catRaw) throw httpError('A transport category is required before accepting', 400);
  const methodRaw = String(method ?? '').trim();
  if (!methodRaw) throw httpError('A transport method is required before accepting', 400);
  const picked = resolveDispatchSelection(catRaw, methodRaw);
  if (!picked) throw httpError('Select a valid transport category and method before accepting', 400);
  const rem = String(remarks ?? '').trim().slice(0, DISPATCH_REMARKS_MAX);
  return {
    note: n,
    refNo: r,
    dispatchCategory: picked.category,
    dispatchMethod: picked.method,
    dispatchRemarks: rem,
  };
}

/** The CRM rows one accepted quotation becomes. Packaging & Forwarding is
 *  the quote's header charge (`shippingCharge` base + `shippingGstPct`) —
 *  the ONE unified charge (2026-12-22). A legacy quote may still carry a
 *  "Packaging & Forwarding" LINE from before the unification: it is NOT a
 *  schedulable item and is folded into that same header charge (base + GST)
 *  so the floor never dates or ships it. */
export function buildOrderRows(q: CoreQuote, items: CoreQuoteItem[], so: { id: string; soNumber: string; org: string; day: string; now: string; actor: string; dispatchNote?: string; dispatchRefNo?: string; dispatchCategory?: string; dispatchMethod?: string; dispatchRemarks?: string; billingAddress?: string; shippingAddress?: string }) {
  const priced = items.filter((it) => it.kind !== 'section');
  const chargeLines = priced.filter((it) => isChargeLine(it.name, it.description));
  let shippingCharge = round2(Number(q.shippingCharge ?? 0));
  let shippingGstPct = round2(Number(q.shippingGstPct ?? 0));
  if (chargeLines.length) {
    const chargeBase = round2(chargeLines.reduce((sum, it) => sum + ((Number(it.amount) || 0) - (Number(it.gstAmount) || 0)), 0));
    const chargeGst = round2(chargeLines.reduce((sum, it) => sum + (Number(it.gstAmount) || 0), 0));
    const base = round2(shippingCharge + chargeBase);
    const gst = round2((shippingCharge * shippingGstPct) / 100 + chargeGst);
    shippingCharge = base;
    shippingGstPct = base > 0 ? round2((gst / base) * 100) : round2(Number(chargeLines[0].gstPct ?? q.gstPctDefault ?? 0));
  }
  const order = {
    id: so.id, org: so.org, soNumber: so.soNumber, zohoId: '', customerName: q.clientName, customerId: q.customerId || '',
    customerUnitId: q.customerUnitId || '', customerUnitName: q.customerUnitName || '',
    value: round2(q.total), currency: q.currency || 'INR', orderStatus: 'local', invoicedStatus: 'local',
    shippedStatus: 'local', paidStatus: 'local', status: 'open', salesperson: so.actor,
    referenceNumber: q.quoteNo, region: q.region,
    billingAddress: String(so.billingAddress ?? '').slice(0, 600),
    shippingAddress: String(so.shippingAddress || q.shipAddress || '').slice(0, 600),
    txDiscountMode: q.txDiscountMode || 'before_tax',
    txDiscountKind: q.txDiscountKind || 'pct',
    txDiscountValue: round2(Number(q.txDiscountValue ?? 0)),
    shippingCharge,
    shippingGstPct,
    roundOff: round2(Number(q.roundOff ?? 0)),
    notes: String(q.notes ?? '').slice(0, 3000),
    terms: String(q.terms ?? '').slice(0, 3000),
    createdDate: so.day,
    lifecycle: 'unscheduled', sourceState: 'active', fingerprint: '', missCount: 0,
    firstSeenAt: so.now, lastSeenAt: so.now, localCreatedAt: so.now, localCreatedBy: so.actor,
    dispatchNote: String(so.dispatchNote ?? ''), dispatchRefNo: String(so.dispatchRefNo ?? ''),
    dispatchCategory: String(so.dispatchCategory ?? ''), dispatchMethod: String(so.dispatchMethod ?? ''),
    dispatchRemarks: String(so.dispatchRemarks ?? ''),
    createdAt: so.now, updatedAt: so.now,
  };
  const lines = items
    .filter((it) => it.kind === 'section' || !isChargeLine(it.name, it.description))
    .map((it) => {
      const isSection = it.kind === 'section';
      if (isSection) {
        // A section is a print-only group header (mig 0272): no qty, no price,
        // never scheduled or dispatched — but it keeps the sheet's order.
        return {
          id: crypto.randomUUID(), soId: so.id, lineKey: `local:${it.no}`, kind: 'section',
          name: it.name, sku: '', description: it.description, mediaJson: '[]',
          qty: 0, unit: '', rate: 0, itemTotal: 0, gstPct: 0,
          dispatchState: 'unscheduled', dispatchedQty: 0,
          isLocalAdded: 0, createdAt: so.now, updatedAt: so.now,
        };
      }
      // The quotation line stores a LIST rate + discount; the floor bills the
      // discounted base. Store the net unit rate so `rate × qty = itemTotal`
      // stays true on every accepted order (founder ask 2026-12-17).
      const itemTotal = round2(it.amount - it.gstAmount);
      const netRate = Number(it.qty) > 0 ? round2(itemTotal / Number(it.qty)) : round2(it.rate);
      return {
        id: crypto.randomUUID(), soId: so.id, lineKey: `local:${it.no}`, kind: 'item', name: it.name, sku: '',
        description: it.description, mediaJson: JSON.stringify(it.media ?? []), qty: it.qty, unit: it.unit, rate: netRate,
        itemTotal, gstPct: it.gstPct, dispatchState: 'unscheduled', dispatchedQty: 0,
        isLocalAdded: 0, createdAt: so.now, updatedAt: so.now,
      };
    });
  const action = {
    id: crypto.randomUUID(), soNumber: so.soNumber, action: 'created-from-quotation', fromStage: null,
    toStage: 'confirm', reason: `Quotation ${q.quoteNo} accepted${so.dispatchRefNo ? ` · Ref ${so.dispatchRefNo}` : ''}`, actor: so.actor, day: so.day, createdAt: so.now,
  };
  return { order, lines, action };
}

/** One parameterised INSERT for a non-core CRM table. */
export const insertSql = (table: string, row: Record<string, unknown>) => {
  const cols = Object.keys(row);
  return { sql: `INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, binds: cols.map((c) => row[c] ?? null) };
};
