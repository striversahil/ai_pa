// core-quote/charges.ts — the header-charge draft shared by BOTH the quotation
// "Edit Details" editor and the dispatch-floor one (2026-12-22).
//
// The quote and the sales order carry the same four fields — the transaction
// discount (kind + value + before/after tax), the Packaging & Forwarding header
// charge (base + GST %) and the round-off — so the draft, its patch and its
// live preview live here once instead of per surface.
import type { CoreQuote } from "./types";

export const num = (v: string): number => (v === "" ? 0 : Number(v) || 0);

export interface ChargesDraft {
  mode: string;
  kind: string;
  value: string;
  shipping: string;
  shippingGst: string;
  roundOff: string;
}

/** The stored charges as editable text boxes (0 shows as empty). */
export function chargesFrom(
  source: Pick<CoreQuote, "txDiscountMode" | "txDiscountKind" | "txDiscountValue" | "shippingCharge" | "shippingGstPct" | "roundOff"> | null | undefined,
  defaultGst: number,
): ChargesDraft {
  const q = source ?? ({} as any);
  return {
    mode: q.txDiscountMode || "before_tax",
    kind: q.txDiscountKind || "pct",
    value: q.txDiscountValue ? String(q.txDiscountValue) : "",
    shipping: q.shippingCharge ? String(q.shippingCharge) : "",
    shippingGst: String(q.shippingGstPct ?? defaultGst),
    roundOff: q.roundOff ? String(q.roundOff) : "",
  };
}

/** The header charges the server reads (all six keys always present). */
export interface ChargesPatch {
  txDiscountMode: string;
  txDiscountKind: string;
  txDiscountValue: number;
  shippingCharge: number;
  shippingGstPct: number;
  roundOff: number;
}

/** The draft as the server reads it (money keys only — notes/terms are theirs). */
export function chargesPatch(draft: ChargesDraft): ChargesPatch {
  return {
    txDiscountMode: draft.mode,
    txDiscountKind: draft.kind,
    txDiscountValue: num(draft.value),
    shippingCharge: num(draft.shipping),
    shippingGstPct: num(draft.shippingGst),
    roundOff: num(draft.roundOff),
  };
}