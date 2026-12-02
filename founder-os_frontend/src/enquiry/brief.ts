// enquiry/brief.ts — the ORDER BRIEF of one item.
//
// Which quote row carries what sales must actually order: a differing spec
// (`specDiff`) and management's `salesNote`. Procurement/management write
// these while quotes are still being collected, so the instruction often sits
// on a row a sales payload never carries (unselected, unshared → vendor
// stripped and dropped by the normalizer). The server therefore projects the
// brief per item (`orderBrief`, see founder-os_backend scopes.ts
// `pickOrderBriefRate`) and that projection wins here; the row ladder below
// is the fallback for management/procurement payloads (full rows) and for a
// cached payload written before the projection existed.
//
// Mirror of scopes.ts#pickOrderBriefRate — guard
// scripts/guards/enquiry-order-brief.test.mjs compares both.
import type { EnquiryItem } from '../types';

export interface OrderBrief {
  /** The differing spec — order THIS, not the client original text. */
  spec: string;
  /** Management's note for this order. */
  note: string;
}

export function orderBriefFor(item: EnquiryItem | undefined): OrderBrief | null {
  const it: any = item;
  if (!it) return null;
  const projected = it.orderBrief;
  if (projected && (projected.salesNote || projected.specDiff)) {
    return {
      spec: String(projected.specDiff ?? '').trim(),
      note: String(projected.salesNote ?? '').trim(),
    };
  }
  const rates: any[] = Array.isArray(it.rates) ? it.rates : [];
  const carried = (r: any) => !!(r && (r.salesNote || (r.specSame === false && r.specDiff)));
  const selIdx = it.selectedRateIdx;
  const decided = rates.find((r) => r?.selected === true)
    ?? (typeof selIdx === 'number' ? rates[selIdx] : undefined)
    ?? rates.find((r) => it.selectedVendor && r?.vendor === it.selectedVendor);
  // One row, both texts — a decided note next to another vendor's spec diff
  // would describe a mixture nobody quoted.
  const row = (carried(decided) ? decided : undefined)
    ?? rates.find((r) => r?.sharedWithSales === true && carried(r))
    ?? rates.find(carried);
  if (!row) return null;
  const spec = row.specSame === false ? String(row.specDiff ?? '').trim() : '';
  const note = String(row.salesNote ?? '').trim();
  if (!spec && !note) return null;
  return { spec, note };
}