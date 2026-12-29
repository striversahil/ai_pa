// management-rates-panel/zero-rate.ts — ₹0 is not a valid price (founder ask
// 2026-12-18). Procurement/Management can no longer create or forward a ₹0
// vendor quote or final rate. Historical rows that already carry ₹0 are never
// re-sent as ₹0: Management must price them or mark them not available.
//
// 2026-12-28 root-cause fix: Save/Finalize used to auto-convert zero-only lines
// to `rateAvailable` (markRateAvailableItem). That silently bypassed unrelated
// lines without a click. `rateAvailable` is now set ONLY by an explicit user
// action (Sales toggle / Procurement price-list referral / Sales memory accept).
// The backend also ignores a stale tab's retired auto-mark note on save.
import type { EnquiryItem } from "@/types";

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
