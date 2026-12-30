// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/types.ts — Sales → Quotation (mig 0222, Qutation_Plan.md).
//
// One quotation = `core_quote` header + `core_quote_item` rows + notes in
// `core_quote_comment`. FE mirror: founder-os_frontend/src/core-quote/types.ts.
// ─────────────────────────────────────────────────────────────────────────────
import type { ItemMedia } from '../../shared/item-media';
import type { QuoteAnalysisView, QuoteNotePreview } from './analysis-pure';
import type { FollowUpState } from './followup-pure';
import type { QuoteDelegation } from './delegation-types';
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
  /** `item` is a priced line; `section` is a non-priced group header row. */
  kind?: 'item' | 'section';
  name: string;
  description: string;
  /** Client attachments carried from the Lead Engine item (photos / PDFs). */
  media: ItemMedia[];
  qty: number;
  unit: string;
  /** List/gross unit rate — the price BEFORE `discountPct` (founder ask
   *  2026-12-17: a Management discount travels to Sales as a real quote line
   *  discount, not as a net-only price). Existing rows carry 0 discount. */
  rate: number;
  /** Customer discount % Management granted (0–100). The taxable base is
   *  rate × qty × (1 − discountPct/100); 0 leaves the old math untouched. */
  discountPct: number;
  gstPct: number;
  gstAmount: number;
  amount: number;
  rateSource: RateSource;
}

export interface QuoteTotals {
  subTotal: number;
  gstTotal: number;
  total: number;
  /** Header-level adjustments (mig 0269); absent on legacy line-only totals. */
  txDiscount?: number;
  txDiscountMode?: string;
  txDiscountKind?: string;
  txDiscountValue?: number;
  afterTaxDiscount?: number;
  shippingBase?: number;
  shippingGst?: number;
  shippingGstPct?: number;
  roundOff?: number;
}

export interface QuoteCharges {
  txDiscountMode?: string;
  txDiscountKind?: string;
  txDiscountValue?: number;
  shippingCharge?: number;
  shippingGstPct?: number;
  roundOff?: number;
}

export interface CoreQuote extends QuoteTotals {
  id: string;
  quoteNo: string;
  enquiryId: string;
  /** ClientLink customer id (Customer Master) — region derives from it. */
  customerId: string;
  /** Selected Customer Master unit snapshot ('' = company-only client). */
  customerUnitId: string; customerUnitName: string;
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
  currency: string;
  status: QuoteStatus;
  source: 'app';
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
  /** Backfill provenance: the estimate this quote was raised from ('' for a
   *  quote created in the app). Also migration 0242's idempotency key. */
  zohoEstimateId: string;
  /** The status that estimate was stored with ('' for an app quote). */
  zohoStatus: string;
}

/** Customer segment resolved with the SAME rule as the leaderboard
 *  (ClientTypeRule + pin; Reseller wins); '' = unclassified. */
export type QuoteSegment = 'consumer' | 'reseller' | '';

/** A quotation as the API serves it: the stored header PLUS the live floor
 *  stage of the sales order it owns (read-only, joined on `soId`). A quote that
 *  was raised from a legacy estimate renders its document from that order. */
export interface QuoteRow extends CoreQuote {
  /** Consumer/reseller classification used by the Quotes board chips + filter. */
  segment?: QuoteSegment;
  delegation?: QuoteDelegation | null;
  /** CrmSalesOrder.lifecycle ('' when the quote has no order). */
  soLifecycle: string;
  /** The order's gross value (0 when the quote has no order). */
  soValue: number;
  /** Linked enquiry's original estimate / enquiry number (search + display). */
  sourceEstimateNumber?: string;
  sourceEnquiryNumber?: string;
  /** Latest human follow-up + effective analyzer verdict (list/detail). */
  latestNote?: QuoteNotePreview | null;
  analysis?: QuoteAnalysisView;
  followUpState?: FollowUpState;
  nextFollowUpAt?: string;
}

export interface QuoteComment {
  id: string;
  quoteId: string;
  author: string;
  text: string;
  kind: 'note' | 'status';
  at: string;
  /** Next follow-up date/time promised by this note (ISO); '' = none. */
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
// Mirror: founder-os_frontend/src/core-quote/types.ts. ONE normalizer owns
// every limit (modules/core-quote/template.ts#normalizeTemplate).
export type PaperSize = 'A4' | 'A5' | 'Letter';
export type PaperOrientation = 'portrait' | 'landscape';
export type BrandField = 'name' | 'address' | 'gstin' | 'phone' | 'email' | 'website';
export type MetaField = 'quoteNo' | 'date' | 'validTill' | 'reference' | 'salesperson';
export type TotalField = 'subTotal' | 'taxDetails' | 'total';
export type TableColumnKey = 'no' | 'name' | 'qty' | 'rate' | 'gst' | 'amount';
export const TABLE_COLUMN_KEYS: readonly TableColumnKey[] = ['no', 'name', 'qty', 'rate', 'gst', 'amount'];
/** Columns that read one stored line value (absent = a free-text column). */
export type BoundColumnKey = 'no' | 'name' | 'qty' | 'rate' | 'gst' | 'amount';
export const BOUND_COLUMN_KEYS: readonly BoundColumnKey[] = ['no', 'name', 'qty', 'rate', 'gst', 'amount'];
export const BRAND_FIELDS: readonly BrandField[] = ['name', 'address', 'gstin', 'phone', 'email', 'website'];
/** Where the logo sits relative to the company-name block. */
export type LogoPlacement = 'left' | 'right' | 'top' | 'bottom';
export const LOGO_PLACEMENTS: readonly LogoPlacement[] = ['left', 'right', 'top', 'bottom'];
/** Text elements whose face, size, colour and weight the builder owns. */
export type TextStyleKey = 'title' | 'meta' | 'parties' | 'totals' | 'section';
export const TEXT_STYLE_KEYS: readonly TextStyleKey[] = ['title', 'meta', 'parties', 'totals', 'section'];
export interface TemplateTextStyle {
  family: string;
  size: number;
  color: string;
  bold: boolean;
  align: 'left' | 'center' | 'right' | '';
}
/** Currencies a quotation may print in (symbol/locale live on the FE). */
export const CURRENCY_CODES = [
  'INR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'QAR', 'KWD', 'OMR', 'SGD', 'MYR', 'THB',
  'AUD', 'NZD', 'CAD', 'CHF', 'JPY', 'CNY', 'ZAR', 'KES', 'NGN', 'BDT', 'LKR', 'NPR',
] as const;
export const META_FIELDS: readonly MetaField[] = ['quoteNo', 'date', 'validTill', 'reference', 'salesperson'];
export const TOTAL_FIELDS: readonly TotalField[] = ['subTotal', 'taxDetails', 'total'];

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
  /** Image layer fill: contain | cover | fill | repeat. */
  fit: 'contain' | 'cover' | 'fill' | 'repeat';
  /** Where the image sits inside the band (repeat centres on top). */
  placement: 'left' | 'center' | 'right' | 'top';
  backgroundColor: string;
  height: number;
  html: string;
  firstPageOnly: boolean;
  /** Footer only: print "Page X of Y". */
  pageNumbers: boolean;
}
export interface TemplateBrand {
  showLogo: boolean;
  logoUrl: string;
  logoScale: number;
  fields: Record<BrandField, boolean>;
  companyName: string;
  /** `{token}` address format, e.g. "{address}\nGSTIN: {gstin}". */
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
  nameAlign: 'left' | 'center' | 'right';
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
  /** The quotation title ("QUOTATION"). */
  title: string;
  // NOTE: the legacy flat `title` alias reads/writes this same value.
  showMeta: boolean;
  meta: Record<MetaField, boolean>;
  labels: Record<MetaField, string>;
  subject: string;
  description: string;
}
export interface TemplateColumn {
  /** Empty = a custom column (a computed one such as Discount is bound). */
  key: TableColumnKey | '';
  /** Bound to a computed value (Discount % / Amount, Amount Before Discount). */
  compute: 'discountPct' | 'discountAmount' | 'gross' | '';
  label: string;
  visible: boolean;
  width: number;
  /** Header + cell alignment ('' = by column type). */
  align: 'left' | 'center' | 'right' | '';
}
export interface TemplateTable {
  columns: TemplateColumn[];
  headerFill: string;
  headerText: string;
  borderColor: string;
  zebra: boolean;
  fontSize: number;
  padding: number;
  /** Print the item description under its name. */
  showDescription: boolean;
  /** Print the unit beside the quantity. */
  showUnit: boolean;
  /** Decimals printed on quantities (0–2). */
  qtyDecimals: number;
  /** Spill to a second page only when the table is longer than this. */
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
  /** Signature only: also print the signatory name. */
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
/** Setting `core_quote:template` — sales-head owned, every agent inherits it.
 *  `schemaVersion 2` carries `design`; the flat fields below are the ROLLOUT
 *  ALIASES (derived from design on save, so an older frontend tab that still
 *  posts them lands in the same design — see template.ts#normalizeTemplate). */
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
/** Header edits a quote viewer may send while draft/issued. */
export interface QuoteHeaderPatch {
  clientName?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  shipAddress?: string;
  billingAddress?: string;
  customerId?: string;
  notes?: string;
  terms?: string;
  txDiscountMode?: string;
  txDiscountKind?: string;
  txDiscountValue?: number;
  shippingCharge?: number;
  shippingGstPct?: number;
  roundOff?: number;
}
export interface QuoteActor { name: string; isManager: boolean }
