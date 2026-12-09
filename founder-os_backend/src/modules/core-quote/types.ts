// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/types.ts — Sales → Quotation (mig 0222, Qutation_Plan.md).
//
// One quotation = `core_quote` header + `core_quote_item` rows + notes in
// `core_quote_comment`. FE mirror: founder-os_frontend/src/core-quote/types.ts.
// ─────────────────────────────────────────────────────────────────────────────

export type QuoteStatus = 'draft' | 'issued' | 'sent' | 'accepted' | 'declined';
export const QUOTE_STATUSES: readonly QuoteStatus[] = ['draft', 'issued', 'sent', 'accepted', 'declined'];

/** management = the decided management final rate · rate-available = the
 *  item was marked "rate available" (no management price — the agent prices
 *  it) · manual = typed by the agent. */
export type RateSource = 'management' | 'rate-available' | 'manual';

/** GST mode (sales-head template): exclusive = GST added on top of
 *  rate × qty; inclusive = the typed rate already carries GST. */
export type GstMode = 'exclusive' | 'inclusive';

export interface CoreQuoteItem {
  no: number;
  itemIndex: number;
  name: string;
  description: string;
  qty: number;
  unit: string;
  rate: number;
  gstPct: number;
  gstAmount: number;
  amount: number;
  rateSource: RateSource;
}

export interface QuoteTotals {
  subTotal: number;
  gstTotal: number;
  total: number;
}

export interface CoreQuote extends QuoteTotals {
  id: string;
  quoteNo: string;
  enquiryId: string;
  org: string;
  clientName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  shipAddress: string;
  currency: string;
  status: QuoteStatus;
  source: 'app' | 'zoho';
  gstPctDefault: number;
  issuedAt: string;
  issuedBy: string;
  sentAt: string;
  acceptedAt: string;
  declinedAt: string;
  soId: string;
  soNumber: string;
  zohoEstimateId: string;
  zohoStatus: string;
  region: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteComment {
  id: string;
  quoteId: string;
  author: string;
  text: string;
  kind: 'note' | 'status';
  at: string;
}

export interface QuoteColumnLabels {
  no: string;
  name: string;
  rate: string;
  qty: string;
  gst: string;
  amount: string;
}

/** Setting `core_quote:template` — sales-head owned, every agent inherits it. */
export interface QuoteTemplate {
  companyName: string;
  companyBlock: string;
  gstin: string;
  logoUrl: string;
  title: string;
  columnLabels: QuoteColumnLabels;
  defaultGstPct: number;
  gstMode: GstMode;
  validityDays: number;
  bankDetails: string;
  terms: string;
  footer: string;
  updatedAt: string;
  updatedBy: string;
}

/** Header edits a quote viewer may send while draft/issued. */
export interface QuoteHeaderPatch {
  clientName?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  shipAddress?: string;
}

export interface QuoteActor {
  name: string;
  isManager: boolean;
}
