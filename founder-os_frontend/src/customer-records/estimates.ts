// customer-records/estimates.ts — a client's open Zoho estimates with items.
// Mirrors founder-os_backend/src/modules/client-link/estimate-items.ts
// (CustomerEstimate / EstimateItem) and GET /api/master-data/customers/:id/estimates.

export interface EstimateItem {
  name: string;
  description: string;
  sku: string;
  qty: number;
  unit: string;
  rate: number;
  discount: string;
  taxPct: number;
  amount: number;
}

export interface CustomerEstimate {
  estimateId: string;
  estimateNumber: string;
  status: string;
  date: string;
  total: number;
  subTotal: number;
  region: string;
  agent: string;
  contactName: string;
  nextStep: string;
  nextStepDate: string;
  enquiryNumber: string;
  lastNote: string;
  lastNoteAt: string;
  items: EstimateItem[];
  itemsFetchedAt: string;
}

export async function fetchCustomerEstimates(id: string): Promise<CustomerEstimate[]> {
  const res = await fetch(`/api/master-data/customers/${encodeURIComponent(id)}/estimates`, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.error || `Request failed (${res.status})`);
  return ((body as any).estimates ?? []) as CustomerEstimate[];
}

const INR = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
export const inr = (n: number): string => INR.format(Number(n) || 0);

/** "12 pcs" / "3" — quantity with its unit when Zoho has one. */
export function qtyLabel(it: EstimateItem): string {
  const q = Number.isInteger(it.qty) ? String(it.qty) : it.qty.toFixed(2);
  return it.unit ? `${q} ${it.unit}` : q;
}
