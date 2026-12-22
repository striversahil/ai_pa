// discount-audit.ts — decided lines whose selected quote carried a vendor
// discount but the decision recorded NO customer discount (founder report
// 2026-12-22: the 31% vendor discount vanished from the decided rate).
//
// Pure helpers: the Worker route reads the cached management queues and asks
// this module which rows still need a discount decision; repair mutates a copy
// of the item list and returns the audit note.
import type { EnquiryItem, EnquiryItemRate } from './types';

export interface DiscountAuditRow {
  enquiryId: string;
  estNumber: string;
  enquiryNumber: string;
  dailyNo: number | null;
  clientCompany: string;
  itemIndex: number;
  itemName: string;
  qty: string;
  vendor: string;
  vendorRate: number;
  vendorDiscount: number;
  finalRate: number;
}

/** The management-chosen quote row (index first, else vendor name). */
export function selectedRateOf(it: EnquiryItem | any): EnquiryItemRate | undefined {
  const rows = Array.isArray(it?.rates) ? it.rates : [];
  const idx = Number(it?.selectedRateIdx);
  if (Number.isInteger(idx) && idx >= 0 && rows[idx]) return rows[idx];
  const vendor = String(it?.selectedVendor ?? '');
  return vendor ? rows.find((r: any) => r && r.vendor === vendor) : undefined;
}

/** Vendor discount carried by the decision: snapshot first, else the quote row. */
export function vendorDiscountOf(it: EnquiryItem | any): number {
  const snap = Number(it?.finalVendorDiscountPercent);
  if (Number.isFinite(snap) && snap > 0) return snap;
  const d = Number(selectedRateOf(it)?.discountPercent);
  return Number.isFinite(d) && d > 0 ? d : 0;
}

export function missingCustomerDiscount(it: EnquiryItem | any): boolean {
  if (!(Number(it?.finalRate) > 0)) return false;
  if (Number(it?.finalDiscountPercent) > 0) return false;
  if (String(it?.discountReviewSkippedAt ?? '').trim()) return false;
  return vendorDiscountOf(it) > 0;
}

export function discountAuditRows(enquiries: any[]): DiscountAuditRow[] {
  const seen = new Set<string>();
  const out: DiscountAuditRow[] = [];
  for (const e of Array.isArray(enquiries) ? enquiries : []) {
    const id = String(e?.id ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const items = Array.isArray(e?.items) ? e.items : [];
    items.forEach((it: any, itemIndex: number) => {
      if (!missingCustomerDiscount(it)) return;
      const q = selectedRateOf(it);
      out.push({
        enquiryId: id,
        estNumber: String(e?.estNumber ?? ''),
        enquiryNumber: String(e?.enquiryNumber ?? ''),
        dailyNo: e?.dailyNo === undefined || e?.dailyNo === null ? null : Number(e.dailyNo),
        clientCompany: String(e?.clientCompany ?? ''),
        itemIndex,
        itemName: String(it?.name ?? ''),
        qty: String(it?.qty ?? ''),
        vendor: String(q?.vendor ?? it?.selectedVendor ?? ''),
        vendorRate: Number(q?.rate) || 0,
        vendorDiscount: vendorDiscountOf(it),
        finalRate: Number(it?.finalRate) || 0,
      });
    });
  }
  return out;
}

export type RepairAction = 'apply' | 'skip';

export interface RepairResult {
  ok: true;
  items: any[];
  note: string;
}

export interface RepairFail {
  ok: false;
  error: string;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** A decided line is never a rate-available bypass. */
function clearDecidedBypass(it: any): void {
  if (!(Number(it?.finalRate) > 0)) return;
  it.rateAvailable = false;
  delete it.rateAvailableNote;
  delete it.rateAvailableAt;
}

/** Apply (record customer discount) or skip one item from the audit list. */
export function applyDiscountRepair(
  items: any[],
  itemIndex: number,
  action: RepairAction,
  discount: unknown,
  nowIso: string,
): RepairResult | RepairFail {
  if (!Array.isArray(items)) return { ok: false, error: 'No items on this enquiry' };
  const idx = Number(itemIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) return { ok: false, error: 'Invalid item index' };
  const it = { ...(items[idx] as any) };
  const vd = vendorDiscountOf(it);
  const next = items.map((x: any, i: number) => (i === idx ? it : x));
  const q = selectedRateOf(it);
  const vendorRate = Number(q?.rate) || 0;
  const finalRate = Number(it.finalRate) || 0;
  if (action === 'skip') {
    it.discountReviewSkippedAt = nowIso;
    if (vd > 0) it.finalVendorDiscountPercent = vd;
    clearDecidedBypass(it);
    const bits = [
      vendorRate > 0 ? `vendor ₹${vendorRate}${vd > 0 ? ` (${vd}% vendor discount)` : ''}` : '',
      `final ₹${finalRate}`,
      `customer discount 0% (vendor ${vd}% not passed on)`,
    ].filter(Boolean);
    return {
      ok: true,
      items: next,
      note: `Discount reviewed — item ${idx + 1}: ${bits.join('; ')}`,
    };
  }
  if (action !== 'apply') return { ok: false, error: 'Unknown action' };
  const raw = discount === undefined || discount === null || discount === '' ? vd : Number(discount);
  if (!Number.isFinite(raw) || raw < 0 || raw > 100) return { ok: false, error: 'Discount must be 0–100%' };
  const d = Math.round(raw * 100) / 100;
  if (d > 0) it.finalDiscountPercent = d;
  else delete it.finalDiscountPercent;
  if (vd > 0) it.finalVendorDiscountPercent = vd;
  delete it.discountReviewSkippedAt;
  const discountedBase = vendorRate > 0 ? r2(vendorRate * (1 - d / 100)) : 0;
  const listRate = finalRate > 0 ? r2(d > 0 && d < 100 ? finalRate / (1 - d / 100) : finalRate) : 0;
  if (vendorRate > 0 && finalRate > 0) {
    it.markup = r2(finalRate - discountedBase);
  }
  clearDecidedBypass(it);
  const bits = [
    vendorRate > 0 ? `vendor ₹${vendorRate}${vd > 0 ? ` (${vd}% vendor discount)` : ''}` : '',
    discountedBase > 0 ? `discounted base ₹${discountedBase}` : '',
    it.markup !== undefined ? `markup ₹${it.markup}` : '',
    `customer discount ${d}%`,
    listRate > 0 ? `list ₹${listRate}` : '',
    `final ₹${finalRate}`,
  ].filter(Boolean);
  return {
    ok: true,
    items: next,
    note: `Customer discount ${d}% recorded on item ${idx + 1}${vd > 0 ? ` (vendor offered ${vd}%)` : ''} — ${bits.join('; ')}`,
  };
}
