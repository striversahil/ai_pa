// management-rates-panel/zero-rate.ts — ₹0 is not a valid price (founder ask
// 2026-12-18). Procurement/Management can no longer create or forward a ₹0
// vendor quote or final rate. Historical rows that already carry ₹0 are never
// re-sent as ₹0: Management prices them with a positive direct final, and any
// Save/Finalize auto-converts a still-zero-only line to rate-available so
// Sales prices it (manual Mark rate available button removed 2026-12-21).
import type { EnquiryItem } from "@/types";

export const RATE_AVAILABLE_ZERO_NOTE = "₹0 rate not allowed — sales to price";

/** Does the item carry any positive vendor quote? */
export function hasPositiveVendorRate(it: Pick<EnquiryItem, "rates">): boolean {
  return (it.rates ?? []).some((r) => Number(r?.rate) > 0);
}

/** Historical zero-only line: not bypassed, no positive vendor quote and no
 *  positive management final rate. Never forward it as ₹0. */
export function isZeroOnlyItem(
  it: Pick<EnquiryItem, "rates" | "finalRate"> & { rateAvailable?: boolean; notAvailable?: boolean },
): boolean {
  return !it.rateAvailable && !it.notAvailable && !hasPositiveVendorRate(it) && !(Number(it.finalRate) > 0);
}

/** Turn a zero-only line into the explicit rate-available bypass (clears any
 *  ₹0 decision/selection and drops invalid ₹0 vendor rows). */
export function markRateAvailableItem<T extends Partial<EnquiryItem> & Record<string, any>>(it: T): T {
  const out: any = {
    ...it,
    rateAvailable: true,
    rateAvailableNote: RATE_AVAILABLE_ZERO_NOTE,
    rateAvailableAt: new Date().toISOString(),
  };
  delete out.finalRate;
  delete out.markup;
  delete out.selectedVendor;
  delete out.selectedRateIdx;
  delete out.finalDiscountPercent;
  delete out.finalizedAt;
  out.rates = (Array.isArray(out.rates) ? out.rates : []).filter((r: any) => Number(r?.rate) > 0);
  return out as T;
}
