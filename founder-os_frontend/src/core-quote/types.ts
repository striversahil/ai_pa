// core-quote/types.ts — Sales → Quotation shapes.
// mirror: founder-os_backend/src/modules/core-quote/types.ts
import type { EnquiryMedia } from "@/types";
import type { QuoteDelegation, QuoteDelegationEvent } from "./delegation-types";
export type QuoteStatus = "draft" | "issued" | "sent" | "accepted" | "declined";
export type RateSource = "management" | "rate-available" | "manual";
export type GstMode = "exclusive" | "inclusive";
export type QuoteSegment = "consumer" | "reseller" | "";

// Mirror: founder-os_backend/src/modules/core-quote/analysis-pure.ts
export type AnalysisField =
  | "satisfactory" | "notAnswering" | "high_value" | "value_above_50k" | "movingSlow"
  | "underDiscussion" | "confirm" | "last_comment_within_5h" | "last_comment_within_10h"
  | "last_comment_older_5h";

export type AnalysisFlags = Record<AnalysisField, boolean>;
import type { FollowUpState } from "./followup";
export interface QuoteNotePreview { id: string; author: string; text: string; at: string; nextFollowUpAt?: string }
export interface QuoteAnalysisView {
  state: "none" | "pending" | "ready" | "failed";
  stale: boolean;
  analyzedAt: string;
  model: string;
  meaningfulUpdate: boolean;
  confirmDate: string;
  reasoning: string;
  summary: string;
  intentScore: number;
  salesAgent: string;
  error: string;
  note: (QuoteNotePreview & { ageHours: number }) | null;
  flags: AnalysisFlags;
}

export interface CoreQuoteItem {
  no: number;
  itemIndex: number;
  /** `item` = priced line; `section` = non-priced group header row. */
  kind?: "item" | "section";
  name: string;
  description: string;
  /** Client attachments carried from the Lead Engine item. */
  media: EnquiryMedia[];
  qty: number;
  unit: string;
  /** List/gross unit rate — BEFORE `discountPct`. */
  rate: number;
  /** Customer discount % Management granted (0–100); taxable base =
   *  rate × qty × (1 − discountPct/100). 0 = legacy identical math. */
  discountPct: number;
  gstPct: number;
  gstAmount: number;
  amount: number;
  rateSource: RateSource;
}

export interface CoreQuote {
  id: string;
  quoteNo: string;
  enquiryId: string;
  customerId?: string;
  customerUnitId?: string;
  customerUnitName?: string;
  org: string;
  clientName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  shipAddress: string;
  billingAddress: string;
  notes: string;
  terms: string;
  txDiscountMode: string;
  txDiscountKind: string;
  txDiscountValue: number;
  shippingCharge: number;
  shippingGstPct: number;
  roundOff: number;
  subTotal: number;
  gstTotal: number;
  total: number;
  currency: string;
  status: QuoteStatus;
  source: "app";
  gstPctDefault: number;
  issuedAt: string;
  issuedBy: string;
  sentAt: string;
  acceptedAt: string;
  declinedAt: string;
  soId: string;
  soNumber: string;
  region: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** List rows only: newest note instant ('' = never). */
  lastNoteAt?: string;
  /** Backfill provenance (migration 0242): the estimate this quote came from.
   *  Empty for a quote raised in the app. */
  zohoEstimateId?: string;
  /** The status that estimate was stored with ('' for an app quote). */
  zohoStatus?: string;
  /** The linked sales order's live floor stage ('' when the quote has none).
   *  A quote raised from a legacy estimate prints that order's own document. */
  soLifecycle?: string;
  /** The linked order's gross value (0 when the quote has no order). */
  soValue?: number;
  /** Original estimate number from the linked Enquiry (backfilled quotes) —
   *  searchable and shown so EST-xxxx lookups reach the local quote. */
  sourceEstimateNumber?: string;
  sourceEnquiryNumber?: string;
  /** Consumer/reseller classification (same rule/theme as the leaderboard). */
  segment?: QuoteSegment;
  /** Latest human follow-up + effective analyzer verdict (list/detail). */
  latestNote?: QuoteNotePreview | null;
  analysis?: QuoteAnalysisView;
  followUpState?: FollowUpState;
  nextFollowUpAt?: string;
  /** Current quotation delegate (Escalate To). */
  delegation?: QuoteDelegation | null;
}

export interface QuoteCharges {
  txDiscountMode?: string;
  txDiscountKind?: string;
  txDiscountValue?: number;
  shippingCharge?: number;
  shippingGstPct?: number;
  roundOff?: number;
}

export interface QuoteComment {
  id: string;
  quoteId: string;
  author: string;
  text: string;
  kind: "note" | "status";
  at: string;
  nextFollowUpAt?: string;
}

export interface QuoteAttachment {
  id: string;
  quoteId: string;
  name: string;
  mime: string;
  size: number;
  kvKey: string;
  kind: string;
  createdAt: string;
  createdBy: string;
  url: string;
}

export interface QuoteColumnLabels {
  no: string;
  name: string;
  rate: string;
  qty: string;
  gst: string;
  amount: string;
}

// ── Document design (WYSIWYG template builder) ─────────────────────────────
// mirror: founder-os_backend/src/modules/core-quote/types.ts
export type PaperSize = "A4" | "A5" | "Letter";
export type PaperOrientation = "portrait" | "landscape";
export type BrandField = "name" | "address" | "gstin" | "phone" | "email" | "website";
export type MetaField = "quoteNo" | "date" | "validTill" | "reference" | "salesperson";
export type TotalField = "subTotal" | "taxDetails" | "total";
export type TableColumnKey = "no" | "name" | "qty" | "rate" | "gst" | "amount";
export const TABLE_COLUMN_KEYS: readonly TableColumnKey[] = ["no", "name", "qty", "rate", "gst", "amount"];
/** Columns that read one stored line value (absent = a free-text column). */
export type BoundColumnKey = "no" | "name" | "qty" | "rate" | "gst" | "amount";
export const BOUND_COLUMN_KEYS: readonly BoundColumnKey[] = ["no", "name", "qty", "rate", "gst", "amount"];
export const BRAND_FIELDS: readonly BrandField[] = ["name", "address", "gstin", "phone", "email", "website"];
/** Where the logo sits relative to the company-name block. */
export type LogoPlacement = "left" | "right" | "top" | "bottom";
export const LOGO_PLACEMENTS: readonly LogoPlacement[] = ["left", "right", "top", "bottom"];
/** Text elements whose face, size, colour and weight the builder owns. */
export type TextStyleKey = "title" | "meta" | "parties" | "totals" | "section";
export const TEXT_STYLE_KEYS: readonly TextStyleKey[] = ["title", "meta", "parties", "totals", "section"];
export interface TemplateTextStyle {
  /** A FONT_FAMILIES entry, or "" for the document face. */
  family: string;
  size: number;
  /** "" keeps the element's own colour (accent / slate). */
  color: string;
  bold: boolean;
  /** "" keeps the element's own alignment. */
  align: "left" | "center" | "right" | "";
}
/** Currencies a quotation may be printed in (label + symbol live in
 *  core-quote/currency.ts; the worker only stores the code). */
export const CURRENCY_CODES = [
  "INR", "USD", "EUR", "GBP", "AED", "SAR", "QAR", "KWD", "OMR", "SGD", "MYR", "THB",
  "AUD", "NZD", "CAD", "CHF", "JPY", "CNY", "ZAR", "KES", "NGN", "BDT", "LKR", "NPR",
] as const;
export const META_FIELDS: readonly MetaField[] = ["quoteNo", "date", "validTill", "reference", "salesperson"];
export const TOTAL_FIELDS: readonly TotalField[] = ["subTotal", "taxDetails", "total"];

export interface TemplatePaper {
  size: PaperSize;
  orientation: PaperOrientation;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
}
export interface TemplateType {
  fontFamily: string;
  fontSize: number;
  textColor: string;
  accentColor: string;
  pageBackground: string;
}
export interface TemplateBand {
  enabled: boolean;
  imageUrl: string;
  fit: "contain" | "cover" | "fill" | "repeat";
  placement: "left" | "center" | "right" | "top";
  backgroundColor: string;
  height: number;
  html: string;
  firstPageOnly: boolean;
  pageNumbers: boolean;
}
export interface TemplateBrand {
  showLogo: boolean;
  logoUrl: string;
  logoScale: number;
  fields: Record<BrandField, boolean>;
  companyName: string;
  addressFormat: string;
  address: string;
  gstin: string;
  phone: string;
  email: string;
  website: string;
  nameColor: string;
  nameSize: number;
  /** Company-name face: a FONT_FAMILIES entry, or empty = the document face. */
  nameFamily: string;
  /** Where the company name sits on the letterhead. */
  nameAlign: "left" | "center" | "right";
  /** Logo side relative to the name block (left/right = adjacent). */
  logoPlacement: LogoPlacement;
}
export interface TemplateParties {
  showBillTo: boolean;
  billToLabel: string;
  showShipTo: boolean;
  shipToLabel: string;
  fields: { contact: boolean; phone: boolean; email: boolean; address: boolean };
}
export interface TemplateMeta {
  title: string;
  showMeta: boolean;
  meta: Record<MetaField, boolean>;
  labels: Record<MetaField, string>;
  subject: string;
  description: string;
}
export interface TemplateColumn {
  /** Empty = a custom column (a computed one such as Discount is bound). */
  key: TableColumnKey | "";
  /** Bound to a computed value (Discount % / Amount, Amount Before Discount). */
  compute: "discountPct" | "discountAmount" | "gross" | "";
  label: string;
  visible: boolean;
  width: number;
  /** Header + cell alignment ("" = by column type: amounts right, labels left). */
  align: "left" | "center" | "right" | "";
}
export interface TemplateTable {
  columns: TemplateColumn[];
  headerFill: string;
  headerText: string;
  borderColor: string;
  zebra: boolean;
  fontSize: number;
  padding: number;
  showDescription: boolean;
  showUnit: boolean;
  qtyDecimals: number;
  /** Keep the whole quotation on ONE page; only a table longer than
   *  `singlePageMaxItems` lines is allowed to spill to a second sheet. */
  singlePageMaxItems: number;
}
export interface TemplateTotals {
  enabled: boolean;
  labels: Record<TotalField, string>;
  currencyBefore: boolean;
  showAmountInWords: boolean;
  showTotalQty: boolean;
  /** Discount is applied to the rate, so a discount line sits above the sub total. */
  showDiscount: boolean;
  discountLabel: string;
  /** Printed currency (a CURRENCY_CODES entry). */
  currency: string;
}
export interface TemplateSection {
  enabled: boolean;
  label: string;
  text: string;
  fontSize: number;
  imageUrl: string;
  showName: boolean;
  name: string;
  imageScale: number;
}
export interface TemplateOther {
  notes: TemplateSection;
  bank: TemplateSection;
  terms: TemplateSection;
  signature: TemplateSection;
}
export interface QuoteTemplateDesign {
  paper: TemplatePaper;
  type: TemplateType;
  watermark: { enabled: boolean; text: string; opacity: number };
  header: TemplateBand;
  footer: TemplateBand;
  brand: TemplateBrand;
  parties: TemplateParties;
  meta: TemplateMeta;
  table: TemplateTable;
  totals: TemplateTotals;
  other: TemplateOther;
  /** Pay-online QR printed beside the bank block. */
  paymentQr: TemplatePaymentQr;
  /** Face / size / colour of each text block — one reusable control. */
  textStyles: Record<TextStyleKey, TemplateTextStyle>;
}

export interface TemplatePaymentQr {
  enabled: boolean;
  imageUrl: string;
  /** UPI id / account name / note under the QR. */
  caption: string;
  size: number;
}

/** Setting `core_quote:template`. `design` is the truth; the flat fields are
 *  rollout aliases derived on save (keep an older open tab usable). */
export interface QuoteTemplate {
  schemaVersion: number;
  design: QuoteTemplateDesign;
  companyName: string;
  companyBlock: string;
  gstin: string;
  logoUrl: string;
  title: string;
  columnLabels: QuoteColumnLabels;
  bankDetails: string;
  terms: string;
  footer: string;
  defaultGstPct: number;
  gstMode: GstMode;
  validityDays: number;
  updatedAt: string;
  updatedBy: string;
}

export interface QuoteDetail {
  quote: CoreQuote;
  items: CoreQuoteItem[];
  comments: QuoteComment[];
  template: QuoteTemplate;
  attachments?: QuoteAttachment[];
  analysis?: QuoteAnalysisView;
  delegation?: QuoteDelegation | null;
  delegationHistory?: QuoteDelegationEvent[];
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
