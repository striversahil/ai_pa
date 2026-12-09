// core-quote/types.ts — Sales → Quotation shapes.
// mirror: founder-os_backend/src/modules/core-quote/types.ts
export type QuoteStatus = "draft" | "issued" | "sent" | "accepted" | "declined";
export type RateSource = "management" | "rate-available" | "manual";
export type GstMode = "exclusive" | "inclusive";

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

export interface CoreQuote {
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
  source: "app" | "zoho";
  gstPctDefault: number;
  subTotal: number;
  gstTotal: number;
  total: number;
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
  /** List rows only: newest note instant ('' = never). */
  lastNoteAt?: string;
}

export interface QuoteComment {
  id: string;
  quoteId: string;
  author: string;
  text: string;
  kind: "note" | "status";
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

export interface QuoteDetail {
  quote: CoreQuote;
  items: CoreQuoteItem[];
  comments: QuoteComment[];
  template: QuoteTemplate;
}

export interface ReadyEnquiry {
  id: string;
  enquiryNumber: string;
  dailyNo: number | null;
  clientCompany: string;
  contactName: string;
  contactPhone: string;
  location: string;
  createdAt: string;
  items: number;
  quotable: number;
  priced: number;
}

export interface ZohoEstimateLine {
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
