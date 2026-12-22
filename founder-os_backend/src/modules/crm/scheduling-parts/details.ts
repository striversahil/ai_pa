// ── CRM dispatch "Edit Details": money + lock rules (pure) ──────────────────
//
// One quotation-shaped editor for the sales order: items & sections, the
// transaction discount, the Packaging & Forwarding header charge, round-off
// and the customer notes/terms. This module owns the two things a plain line
// amend never needed:
//
//   1. EFFECTIVE LINE MONEY — a client-confirmed net rate / GST % / unit is a
//      local overlay (`amendedRate`/`amendedGstPct`/`amendedUnit`), exactly
//      like `amendedName`/`amendedQty`, so the outside-book sync can never
//      undo it.
//   2. THE SHIPPED-MONEY LOCK — once a line has left the floor its rate/GST is
//      locked, and once ANY line has left, the order's charges are locked.
//      Quantity may still go up (that is new work, not a retroactive price
//      change); names, descriptions, notes and terms stay editable.
//
// MIRROR: founder-os_frontend/src/crm/lifecycle.ts — same names, same
// semantics. `scripts/guards/crm-details-edit.test.mjs` asserts they agree.
// The document maths mirror is core-quote/document.ts#computeTotals (frontend)
// ↔ core-quote/pure.ts#computeTotals (imported below).
import { computeTotals, round2 } from '../../core-quote/pure';
import type { DetailsHeaderPatch, ItemLike } from './types';

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const str = (v: unknown): string => String(v ?? '').trim();

/** Shown wherever a money field is locked — the UI prints the same sentence. */
export const MONEY_LOCKED_MESSAGE =
  'Already dispatched — the rate and GST of this line are locked. Correct the next line, or reopen the balance through a fresh amendment.';

export const HEADER_LOCKED_MESSAGE =
  'Something on this order has already been dispatched — the discount, Packaging & Forwarding and round-off are locked.';

/** The header fields that move money (notes/terms are free text, never locked). */
export const HEADER_MONEY_KEYS = [
  'txDiscountMode',
  'txDiscountKind',
  'txDiscountValue',
  'shippingCharge',
  'shippingGstPct',
  'roundOff',
] as const;

/** Has any quantity on this order left the floor? */
export function anyLineDispatched(items: readonly ItemLike[] | null | undefined): boolean {
  return (items || []).some(
    (it) => Number((it as any)?.dispatchedQty ?? 0) > 1e-6 || (it as any)?.dispatchState === 'dispatched',
  );
}

/** Rate/GST on THIS line is locked once any quantity of it shipped. */
export function lineMoneyLocked(item: ItemLike | undefined | null): boolean {
  if (!item) return false;
  return Number((item as any)?.dispatchedQty ?? 0) > 1e-6 || (item as any)?.dispatchState === 'dispatched';
}

/** Unit the floor bills against: the confirmed overlay wins over the source. */
export function effectiveUnit(item: Pick<ItemLike, 'unit' | 'amendedUnit'> | null | undefined): string {
  if (!item) return '';
  const over = (item as any).amendedUnit;
  if (over !== null && over !== undefined && str(over) !== '') return str(over);
  return str(item.unit);
}

/** NET unit rate the floor bills: the confirmed overlay wins over the source. */
export function effectiveRate(item: Pick<ItemLike, 'rate' | 'amendedRate'> | null | undefined): number {
  if (!item) return 0;
  const over = (item as any).amendedRate;
  if (over !== null && over !== undefined) return num(over);
  return num(item.rate);
}

/** GST % of the line: the confirmed overlay wins over the copied/source rate. */
export function effectiveGstPct(item: Pick<ItemLike, 'gstPct' | 'amendedGstPct'> | null | undefined): number {
  if (!item) return 0;
  const over = (item as any).amendedGstPct;
  if (over !== null && over !== undefined) return num(over);
  return num(item.gstPct);
}

/** Live lines only — sections and floor-removed rows are never priced work. */
export function pricedLines(items: readonly ItemLike[] | null | undefined): ItemLike[] {
  return (items || []).filter(
    (it) => !!it && !(it as any).removedAt && String((it as any).kind ?? '') !== 'section',
  );
}

/** Billable quantity: the confirmed overlay wins over the source qty. */
export function lineQty(item: ItemLike | null | undefined): number {
  if (!item) return 0;
  const over = (item as any).amendedQty;
  if (over !== null && over !== undefined) return num(over);
  return num((item as any).qty);
}

/** NET unit rate the sheet prints: `itemTotal / qty` (a legacy row kept the
 *  list price in `rate` with the discount folded into `itemTotal`), else the
 *  confirmed/original rate. MIRROR: core-quote/so-document.ts#printedRate. */
export function netRate(item: ItemLike | null | undefined): number {
  if (!item) return 0;
  const over = (item as any).amendedRate;
  if (over !== null && over !== undefined) return num(over);
  const qty = lineQty(item);
  const base = num((item as any).itemTotal);
  if (qty > 0 && base > 0) return round2(base / qty);
  return effectiveRate(item);
}

/** Taxable base of a line (stored `itemTotal`, else qty × net rate). */
export function lineBase(item: ItemLike): number {
  const stored = num((item as any).itemTotal);
  if (stored > 0) return round2(stored);
  return round2(lineQty(item) * effectiveRate(item));
}

/**
 * The blended GST rate a legacy order prints when its lines carry none.
 * MIRROR: founder-os_frontend/src/core-quote/so-document.ts#effectiveGstPct —
 * one implied rate over the whole order so the sheet still reconciles with the
 * order value instead of printing a short figure.
 */
export function impliedGstPct(
  order: { value?: number; shippingCharge?: number; shippingGstPct?: number } | null | undefined,
  items: readonly ItemLike[] | null | undefined,
): number {
  const lines = pricedLines(items);
  if (lines.some((it) => num((it as any).gstPct) > 0 || num((it as any).amendedGstPct) > 0)) return 0;
  const base = round2(lines.reduce((sum, it) => sum + lineBase(it), 0));
  const shipGross = num(order?.shippingCharge) * (1 + num(order?.shippingGstPct) / 100);
  const value = num(order?.value) - shipGross;
  if (base <= 0 || value <= base) return 0;
  return round2((value / base - 1) * 100);
}

/** The order-header charges as computeTotals reads them. */
export function chargesFromHeader(order: DetailsHeaderPatch | Record<string, any> | null | undefined) {
  return {
    txDiscountMode: str((order as any)?.txDiscountMode) === 'after_tax' ? 'after_tax' : 'before_tax',
    txDiscountKind: str((order as any)?.txDiscountKind) === 'amount' ? 'amount' : 'pct',
    txDiscountValue: num((order as any)?.txDiscountValue),
    shippingCharge: num((order as any)?.shippingCharge),
    shippingGstPct: num((order as any)?.shippingGstPct),
    roundOff: num((order as any)?.roundOff),
  };
}

/**
 * The payable total the SO document prints for these lines + header — the
 * number `CrmSalesOrder.value` must equal after an edit. Pass `impliedPct` when
 * the caller already derived it from the PRE-edit value (avoids the circular
 * value → pct → value derivation on legacy rows).
 */
export function computeOrderValue(
  order: DetailsHeaderPatch | Record<string, any> | null | undefined,
  items: readonly ItemLike[] | null | undefined,
  impliedPct?: number,
): number {
  const pct = impliedPct === undefined ? impliedGstPct(order as any, items) : impliedPct;
  const priced = pricedLines(items).map((it) => {
    const base = lineBase(it);
    const gstPct = effectiveGstPct(it) > 0 ? effectiveGstPct(it) : pct;
    const gstAmount = round2((base * gstPct) / 100);
    return { gstAmount, amount: round2(base + gstAmount) };
  });
  return round2(computeTotals(priced as any, chargesFromHeader(order)).total);
}

/** Do the two header patches move any money? (notes/terms never do) */
export function headerMoneyChanged(
  current: DetailsHeaderPatch | null | undefined,
  next: DetailsHeaderPatch | null | undefined,
): boolean {
  if (!next) return false;
  for (const key of HEADER_MONEY_KEYS) {
    if (!(key in (next as any))) continue;
    const before = key === 'txDiscountMode' || key === 'txDiscountKind' ? str((current as any)?.[key]) : num((current as any)?.[key]);
    const after = key === 'txDiscountMode' || key === 'txDiscountKind' ? str((next as any)?.[key]) : num((next as any)?.[key]);
    if (before !== after) return true;
  }
  return false;
}

/** Is the header edit blocked by an earlier dispatch? */
export function headerEditBlocked(
  items: readonly ItemLike[] | null | undefined,
  current: DetailsHeaderPatch | null | undefined,
  next: DetailsHeaderPatch | null | undefined,
): boolean {
  return anyLineDispatched(items) && headerMoneyChanged(current, next);
}