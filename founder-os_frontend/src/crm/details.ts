// crm/details.ts — dispatch "Edit Details" money + lock rules (frontend copy).
//
// MIRROR of `founder-os_backend/src/modules/crm/scheduling-parts/details.ts`.
// Same names, same semantics — change both together.
// `scripts/guards/crm-details-edit.test.mjs` runs both over one fixture corpus.
//
// The editor edits the SAME document the quotation did: items & sections, the
// transaction discount, Packaging & Forwarding (+GST), round-off and the
// customer notes/terms. Two rules are unique to the floor:
//   1. a client-confirmed net rate / GST% / unit rides as a local overlay
//      (amendedRate/amendedGstPct/amendedUnit) so the source sync can never
//      undo it;
//   2. shipped money is locked — a line that already left keeps its rate/GST,
//      and once ANY line left, the order charges are frozen. Notes/terms and
//      line text stay editable.
import { computeTotals, round2 } from "@/core-quote/document";
import type { DetailsHeaderPatch, ItemLike } from "./lifecycle";

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string => String(v ?? "").trim();

export const MONEY_LOCKED_MESSAGE =
  "Already dispatched — the rate and GST of this line are locked. Correct the next line, or reopen the balance through a fresh amendment.";

export const HEADER_LOCKED_MESSAGE =
  "Something on this order has already been dispatched — the discount, Packaging & Forwarding and round-off are locked.";

export const HEADER_MONEY_KEYS = [
  "txDiscountMode",
  "txDiscountKind",
  "txDiscountValue",
  "shippingCharge",
  "shippingGstPct",
  "roundOff",
] as const;

export function anyLineDispatched(items: readonly ItemLike[] | null | undefined): boolean {
  return (items || []).some(
    (it) => Number((it as any)?.dispatchedQty ?? 0) > 1e-6 || (it as any)?.dispatchState === "dispatched",
  );
}

export function lineMoneyLocked(item: ItemLike | undefined | null): boolean {
  if (!item) return false;
  return Number((item as any)?.dispatchedQty ?? 0) > 1e-6 || (item as any)?.dispatchState === "dispatched";
}

export function effectiveUnit(item: Pick<ItemLike, "unit" | "amendedUnit"> | null | undefined): string {
  if (!item) return "";
  const over = item.amendedUnit;
  if (over !== null && over !== undefined && str(over) !== "") return str(over);
  return str(item.unit);
}

export function effectiveRate(item: Pick<ItemLike, "rate" | "amendedRate"> | null | undefined): number {
  if (!item) return 0;
  const over = item.amendedRate;
  if (over !== null && over !== undefined) return num(over);
  return num(item.rate);
}

export function effectiveGstPct(item: Pick<ItemLike, "gstPct" | "amendedGstPct"> | null | undefined): number {
  if (!item) return 0;
  const over = item.amendedGstPct;
  if (over !== null && over !== undefined) return num(over);
  return num(item.gstPct);
}

/** Live lines only — sections and floor-removed rows are never priced work. */
export function pricedLines(items: readonly ItemLike[] | null | undefined): ItemLike[] {
  return (items || []).filter(
    (it) => !!it && !(it as any).removedAt && String((it as any).kind ?? "") !== "section",
  );
}

export function lineQty(item: ItemLike | null | undefined): number {
  if (!item) return 0;
  const over = (item as any).amendedQty;
  if (over !== null && over !== undefined) return num(over);
  return num((item as any).qty);
}

/** NET unit rate the sheet prints — MIRROR: core-quote/so-document.ts#printedRate. */
export function netRate(item: ItemLike | null | undefined): number {
  if (!item) return 0;
  const over = (item as any).amendedRate;
  if (over !== null && over !== undefined) return num(over);
  const qty = lineQty(item);
  const base = num((item as any).itemTotal);
  if (qty > 0 && base > 0) return round2(base / qty);
  return effectiveRate(item);
}

export function lineBase(item: ItemLike): number {
  const stored = num((item as any).itemTotal);
  if (stored > 0) return round2(stored);
  return round2(lineQty(item) * effectiveRate(item));
}

/** The blended GST a legacy order prints when none of its lines carry one.
 *  MIRROR: backend scheduling-parts/details.ts#impliedGstPct. */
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

export function chargesFromHeader(order: DetailsHeaderPatch | Record<string, any> | null | undefined) {
  return {
    txDiscountMode: str((order as any)?.txDiscountMode) === "after_tax" ? "after_tax" : "before_tax",
    txDiscountKind: str((order as any)?.txDiscountKind) === "amount" ? "amount" : "pct",
    txDiscountValue: num((order as any)?.txDiscountValue),
    shippingCharge: num((order as any)?.shippingCharge),
    shippingGstPct: num((order as any)?.shippingGstPct),
    roundOff: num((order as any)?.roundOff),
  };
}

/** Payable total these lines + header print as — the number the order value
 *  must equal after an edit. MIRROR: backend #computeOrderValue. */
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

export function headerMoneyChanged(
  current: DetailsHeaderPatch | null | undefined,
  next: DetailsHeaderPatch | null | undefined,
): boolean {
  if (!next) return false;
  for (const key of HEADER_MONEY_KEYS) {
    if (!(key in (next as any))) continue;
    const before = key === "txDiscountMode" || key === "txDiscountKind" ? str((current as any)?.[key]) : num((current as any)?.[key]);
    const after = key === "txDiscountMode" || key === "txDiscountKind" ? str((next as any)?.[key]) : num((next as any)?.[key]);
    if (before !== after) return true;
  }
  return false;
}

export function headerEditBlocked(
  items: readonly ItemLike[] | null | undefined,
  current: DetailsHeaderPatch | null | undefined,
  next: DetailsHeaderPatch | null | undefined,
): boolean {
  return anyLineDispatched(items) && headerMoneyChanged(current, next);
}