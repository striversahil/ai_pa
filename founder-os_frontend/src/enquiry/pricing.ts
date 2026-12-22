// enquiry/pricing.ts — pure pricing math for the Management review panel.
//
// Extracted from ManagementRatesPanel.tsx (no behavior change). Everything
// here is pure (no React): final-rate computation, bulk-split, share keys.
// The panel component keeps ONLY staged-input state + rendering.
import { parseMoneyInput, parseSignedMoneyInput } from "@/types";
import type { EnquiryItem, EnquiryItemRate } from "@/types";

export const RATE_STATUS_LABEL: Record<string, string> = {
  "": "Rate Pending",
  rate_pending: "Rate Pending",
  rates_received: "Rates Received",
  finalized: "Finalized",
  sent: "Sent to Client",
};

export const fmtINR = (n: number | null | undefined): string =>
  `₹${Number(n || 0).toLocaleString("en-IN")}`;

/** Round UP to the next multiple of 5 (exact multiples stay). The 1e-6
 *  epsilon keeps float dust (e.g. 1050.0000001) from jumping a bracket. */
export const ceil5 = (x: number): number => Math.ceil((x - 1e-6) / 5) * 5;

/** Under 100 the ceil5 rounding is skipped — small hardware is quoted
 *  to the rupee. Mirrors the same rule in ManagementRatesPanel. */
export const finalRound = (x: number): number => (x < 100 ? Math.round(x) : ceil5(x));

export const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
/** 4-decimal rounding for a derived list rate (net ÷ (1 − d) repeats). */
export const round4 = (n: number): number => Math.round((Number(n) || 0) * 10000) / 10000;

/** The list/gross unit rate behind a net rate at a customer discount %
 *  (founder ask 2026-12-17). A ₹2100 list at 20% off and a ₹1680 net are the
 *  same money: discount-first-then-margin == margin-first-then-discount.
 *  Mirror: founder-os_backend/src/modules/core-quote/pure.ts#listRateFromNet. */
export function listRateFromNet(net: number, discountPct: number | undefined): number {
  const d = discountPct !== undefined && Number.isFinite(discountPct) ? Math.min(100, Math.max(0, discountPct)) : 0;
  const n = Number(net) || 0;
  if (d <= 0 || d >= 100) return round4(n);
  return round4(n / (1 - d / 100));
}

/** Rupee discount behind a net price at a customer discount % (list − net). */
export function discountAmountFromNet(net: number, discountPct: number | undefined, qty = 1): number {
  const n = (Number(net) || 0) * (Number(qty) || 0);
  const gross = listRateFromNet(net, discountPct) * (Number(qty) || 0);
  return round2(gross - n);
}

/** Final customer rate: vendor rate → vendor discount → management margin →
 *  finalRound (ceil5 >=100, rupee-round <100). Mirrors the backend decision math (same order, same rounding). */
export function finalFromMargin(vendorRate: number, discountPercent: number | undefined, marginPercent: number): number {
  const d = discountPercent !== undefined && Number.isFinite(discountPercent) ? discountPercent : 0;
  const discounted = vendorRate * (1 - d / 100);
  return finalRound(discounted * (1 + marginPercent / 100));
}

/** Per-alternate price draft: each shared quote may carry its own margin %
 *  or its own direct final ₹ (founder ask 2026-12-17). */
export interface RowPriceDraft {
  mode: "percent" | "final";
  pct: string;
  final: string;
}

/** Final for one shared quote. `fallbackPct` is the item's margin %, used
 *  until management types a per-row override. */
export function rowFinalFromDraft(
  vendorRate: number,
  discountPercent: number | undefined,
  draft: RowPriceDraft | undefined,
  fallbackPct: number | null,
): number | null {
  const d = discountPercent !== undefined && Number.isFinite(discountPercent) ? discountPercent : 0;
  const base = vendorRate * (1 - d / 100);
  if (!Number.isFinite(base)) return null;
  if (draft?.mode === "final") {
    const f = draft.final.trim() ? parseMoneyInput(draft.final) : null;
    return f !== null && Number.isFinite(f) && f >= 0 ? finalRound(f) : null;
  }
  const typed = draft?.pct.trim() ? parseSignedMoneyInput(draft.pct) : null;
  const pct = typed !== null && Number.isFinite(typed) ? typed : fallbackPct;
  if (pct === null || !Number.isFinite(pct)) return null;
  return finalRound(base * (1 + pct / 100));
}

/** Draft inputs for every stored shared alternate, keyed item|row. Existing
 *  finals reopen in Final ₹ mode so a saved number is never re-derived. */
export function sharedDraftsFromItems(items: EnquiryItem[]): Record<string, RowPriceDraft> {
  const out: Record<string, RowPriceDraft> = {};
  items.forEach((it, i) => {
    const rawDisc = Number((it as any).finalDiscountPercent);
    const disc = Number.isFinite(rawDisc) && rawDisc >= 0 && rawDisc <= 100 ? rawDisc : 0;
    (it.rates ?? []).forEach((r) => {
      if ((r as any).sharedWithSales !== true) return;
      const stored = Number((r as any).sharedFinalRate);
      if (!Number.isFinite(stored) || stored < 0) return;
      const pct = marginFromFinal(Number(r.rate), disc, stored);
      out[shareKey(i, r)] = {
        mode: "final",
        final: String(stored),
        pct: pct !== null && Number.isFinite(pct) ? String(Math.round(pct * 100) / 100) : "",
      };
    });
  });
  return out;
}

/** Margin % implied by a direct final-₹ entry (for display/validation). */
export function marginFromFinal(vendorRate: number, discountPercent: number | undefined, finalRate: number): number | null {
  const d = discountPercent !== undefined && Number.isFinite(discountPercent) ? discountPercent : 0;
  const base = vendorRate * (1 - d / 100);
  if (!(base > 0) || !(finalRate >= 0)) return null;
  return ((finalRate - base) / base) * 100;
}

/** The management-chosen quote row (index first, else vendor name).
 *  MIRROR: backend modules/enquiries/discount-audit.ts#selectedRateOf. */
export function selectedQuoteRow(it: any): EnquiryItemRate | undefined {
  const rows: EnquiryItemRate[] = Array.isArray(it?.rates) ? it.rates : [];
  const idx = Number(it?.selectedRateIdx);
  if (Number.isInteger(idx) && idx >= 0 && rows[idx]) return rows[idx];
  const vendor = String(it?.selectedVendor ?? "");
  return vendor ? rows.find((r) => r && r.vendor === vendor) : undefined;
}

/** Vendor discount the decided rate carries (snapshot first, then the quote
 *  row). MIRROR: backend #vendorDiscountOf. */
export function vendorDiscountOf(it: any): number {
  const snap = Number(it?.finalVendorDiscountPercent);
  if (Number.isFinite(snap) && snap > 0) return snap;
  const d = Number(selectedQuoteRow(it)?.discountPercent);
  return Number.isFinite(d) && d > 0 ? d : 0;
}

/** Share-toggle key: vendor+rate identity so appended/dropped rows can't
 *  shift staged toggles (keyed by content, never by row index). */
export function shareKey(itemIndex: number, r: { vendor?: string; rate?: number }): string {
  return `${itemIndex}|${String(r?.vendor ?? "")}|${Number(r?.rate)}`;
}

/** Bulk combined-final split: one total across N vendor bases, proportional
 *  to each base, each finalRound (ceil5 >=100, rupee-round <100; last line absorbs drift). */
export function splitBulkTotal(bases: number[], total: number): number[] {
  const sum = bases.reduce((a, b) => a + b, 0);
  if (!(sum > 0) || !(total >= 0) || bases.length === 0) return bases.map(() => 0);
  const out = bases.map((b) => finalRound((b / sum) * total));
  const drift = Math.round(total - out.reduce((a, b) => a + b, 0));
  out[out.length - 1] += drift;
  return out;
}
