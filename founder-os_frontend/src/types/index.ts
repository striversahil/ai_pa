export interface Agent {
  id: string;
  name: string;
  initials: string;
  color: string;
  status: string;
  /** Roster email (when the backend serves it) — used to match the
   *  signed-in user to their own agent row. */
  email?: string | null;
  /** Sales-roster type: dashboard telecaller vs field staff (referred leads). */
  type?: 'telecaller' | 'field_staff';
  /** Region (R1–R4) from the sales roster; '' = unmapped. */
  region?: string;
}

export interface Activity {
  id: string;
  type: 'creation' | 'assignment' | 'status_change' | 'update';
  text: string;
  timestamp: string;
  agentId?: string;
}

export interface EnquiryRequirement {
  text: string;
  imageUrl?: string;
}

/** One purchasable line item (manual entry in the modal; AI split kept off). */
export interface EnquiryMedia {
  type: 'image' | 'video' | 'pdf';
  url: string;
  name?: string;
}

export interface EnquiryItemRate {
  vendor: string;
  rate: number;
  /** Per-quote size (e.g. "8 x 32") — each vendor quotes their own size;
   *  shown on every rate row in procurement + management views. */
  size?: string;
  /** Procurement-entered discount % the vendor offers (0-100). Info-only,
   *  shown to Management alongside the rate. */
  discountPercent?: number;
  /** Per-quote vendor description (address/contact/terms). */
  description?: string;
  /** Procurement note intended for the sales team — only the selected vendor's
   *  salesNote is forwarded to sales with the final rate (founder can edit it
   *  before finalizing). */
  salesNote?: string;
  /** Management-shared alternate: shown to sales as a visible option beside
   *  the decided rate. The finalRate stays the quoted default. */
  sharedWithSales?: boolean;
  /** Per-quote sales final for a shared alternate (item margin % applied to
   *  this quote). Shown to sales as the alternate's price. */
  sharedFinalRate?: number;
  /** False when this quote's spec differs from the item spec. */
  specSame?: boolean;
  /** The differing spec, logged when specSame is false. */
  specDiff?: string;
  /** Per-vendor reference attachments (photos/drawings/PDFs backing THIS
   *  quote). The selected vendor's refs forward to sales with the final rate. */
  references?: EnquiryMedia[];
  /** Server-set on the management-chosen quote for non-privileged readers
   *  (locates the selected quote without exposing the vendor name). */
  selected?: boolean;
  /** ISO instant the quote was logged (older rows lack it). */
  quotedAt?: string;
  /** Server-set on a sales payload row whose vendor name was stripped (the
   *  decided quote + management-shared alternates). Mirrors the BE marker —
   *  it is the only identity such a row has, so never filter on `vendor`. */
  anonymous?: boolean;
}

export interface EnquiryItem {
  name: string;
  qty: string;
  spec: string;
  /** Client's own wording for this line (AI intake); shown under the
   *  canonical name so sales can see what was actually asked for. */
  verbatim?: string;
  media?: EnquiryMedia[];
  /** Vendor rates collected by Procurement. */
  rates?: EnquiryItemRate[];
  /** Sales-facing ORDER BRIEF, projected by the server per item
   *  (scopes.ts#pickOrderBriefRate): the note/diff rows are vendor-stripped
   *  for sales and mostly dropped by the normalizer, so a per-row brief was
   *  invisible outside root. TEXT ONLY — never a vendor, rate or markup. */
  orderBrief?: { salesNote?: string; specDiff?: string };
  /** Management decision: chosen vendor + markup + finalized rate. */
  selectedVendor?: string;
  /** Index into `rates` of the management-chosen quote — disambiguates
   *  duplicate vendor names (same vendor, two makes). */
  selectedRateIdx?: number;
  markup?: number;
  finalRate?: number;
  /** Sales-facing unit of the final rate ("pc", "mtr", "kg"): the
   * Management override the card prints with the shared rate. Empty = the
   * decided quote's own `size` (today's default). Text only. */
  rateUnit?: string;
  /** Management-decided discount % to pass to customer (0-100). Applied
   *  on the vendor rate before markup: discountedBase = rate*(1-discount/100). */
  finalDiscountPercent?: number;
  /** Vendor discount % snapshot at decision time (management-only). */
  finalVendorDiscountPercent?: number;
  /** Management reviewed the missing discount and chose not to pass it on. */
  discountReviewSkippedAt?: string;
  /** ISO instant the item was finalized. */
  finalizedAt?: string;
  /** Rate availability: true = rate already available, the item skips the
   *  procurement→management loop. Sales marks it directly; Procurement sets it
   *  through "Refer to price list". False/absent = rate unavailable. */
  rateAvailable?: boolean;
  /** Why the rate is available without vendor quotes. Procurement's
   *  "Refer to price list" stamps "Refer to price list" here; shown to Sales
   *  and Management. Cleared with `rateAvailable`. */
  rateAvailableNote?: string;
  /** ISO instant `rateAvailable` was last turned on (server-stamped). */
  rateAvailableAt?: string;
  /** Not available: procurement asks (loop record), management approves with
   *  shared text → sales sees badge. */
  notAvailable?: boolean;
  notAvailableReason?: string;
  notAvailableAt?: string;
  /** Management-internal handling: true = management sources this item's
   *  rates itself; the procurement queue skips it. Management-only flag. */
  internalRates?: boolean;
  internalRatesAt?: string;
  /** Deterministic loop records (spec asks, queries, rate asks, not-available
   *  asks, notes). Sole routing + audit mechanism — see backend loops.ts. */
  loops?: LoopRecord[];
  /** Client → server loop verbs (open/answer/forward/withdraw/reject).
   *  Validated + applied in the backend loop engine, never persisted. */
  loopOpen?: { kind: LoopKind; text: string; media?: EnquiryMedia[] };
  loopAnswer?: { id: string; text: string; media?: EnquiryMedia[]; answers?: { key?: string; question?: string; answer: string }[] };
  /** Forward a query, or transmit a procurement spec draft to Sales. */
  loopForward?: { id: string; to: LoopParty; text?: string; media?: EnquiryMedia[] };
  loopWithdraw?: { id: string };
  loopReject?: { id: string; text?: string };
  /** AI bulk intake: true = raw "Add via AI" item awaiting the GH intake
   *  action, which replaces it with vision-split items. */
  aiPending?: boolean;
  /** Stable AI-intake row id pairing stored rows to a router split. */
  lineId?: string;
  /** Matched Product Line product id (AI-validated or user-picked). */
  productId?: string;
  /** Ambiguous-item candidates from the AI resolver (validated active products). */
  aiInferredProducts?: { id: string; name: string; category: string }[];
  /** Sales explicitly kept this item unclassified (hides the inferred picker). */
  classificationMarked?: 'unclassified';
  /** Latest AI required-spec verification remark for the chosen product. */
  aiSpecRemark?: string;
  aiSpecCheckedAt?: string;
  /** Sales-negotiated target: client-side expected price + optional note.
   *  Procurement sees it as the negotiation target, management beside rates. */
  expectedRate?: number;
  expectedNote?: string;
  /** KYP grounding: canonical product inferred by Call-2 lookup. */
  kypItem?: string;
  /** Category inferred by Call-2 lookup (mirrors backend `category`). */
  category?: string;
  /** Per-item spec completeness vs KYP required_attributes. */
  kypMissing?: string[];
  kypComplete?: boolean;
  /** Outstanding amendment on an already-quoted enquiry. Mirrors backend
   *  `EnquiryItem.variation` (guard `enquiry-variation-tag`). */
  variation?: 'new_line' | 'spec_revised';
}

export type LoopParty = 'sales' | 'procurement' | 'management';
export type LoopKind = 'spec' | 'query' | 'rates' | 'not_available' | 'note';
export type LoopStatus = 'open' | 'answered' | 'withdrawn' | 'rejected';

export interface AiSpecItem {
  key: string;
  question: string;
  answer?: string;
  answeredAt?: string;
}

export interface LoopRecord {
  id: string;
  kind: LoopKind;
  text: string;
  media?: EnquiryMedia[];
  openedBy: LoopParty;
  openedAt: string;
  holder: LoopParty;
  status: LoopStatus;
  answer?: { text: string; media?: EnquiryMedia[]; by: LoopParty; at: string };
  forwarded?: { by: LoopParty; at: string; from: LoopParty; to: LoopParty };
  closedAt?: string;
  internal?: boolean;
  /** Raised by the AI required-spec check during intake. */
  origin?: 'ai';
  /** Product Line guide attrKey this AI flag asks for. */
  specKey?: string;
  /** Product Line product id this AI flag belongs to. */
  specProductId?: string;
  /** Consolidated AI spec flag lines (question + per-line answer). */
  specItems?: AiSpecItem[];
}

// Queue predicates live in @/enquiry/queue (single frontend source of truth,
// mirroring the backend `modules/enquiries/queues.ts`). Re-exported here so
// existing `@/types` imports keep working.
export {
  itemNeedsRates,
  isSubmitted,
  itemNeedsDecision,
  hasFreshUnquotedWork,
  hasPendingVariationWork,
  isFreshQuotableItem,
  isProcurementPendingEnquiry,
  isProcurementHistoryEnquiry,
  isZohoCancelledStatus,
  isZohoClosedStatus,
  isManagementPendingEnquiry,
  procurementSubmittable,
  isManagementHistoryEnquiry,
} from "@/enquiry/queue";

export interface Enquiry {
  id: string;
  estNumber: string;
  /** Zoho Books org of the linked estimate (BUI + DPG share EST numbers). */
  organizationId?: string;
  /** Daily sequence: Enquiry No {dailyNo} - {DD} {MON} {source}. Auto-assigned,
   *  counter resets every IST day. */
  dailyNo?: number | null;
  /** Enquiry source (default TL). Stored values only — `Marketing` is a
   *  picker group in EnquiryModal, never stored; the channel is saved. */
  source?: string;
  enquiryNumber?: string;
  sourceLead?: string;
  location?: string;
  clientCompany: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  title: string;
  description: string;
  priority: 'high' | 'medium' | 'low';
  status: 'new' | 'contacted' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost';
  /** Procurement workflow: '' | rate_pending | rates_received | finalized. */
  rateStatus?: string;
  /** Explicit procurement handoff: ISO instant of "Submit to Management".
   *  Only submitted enquiries enter the management queue. */
  procurementSubmittedAt?: string;
  assignedAgentId: string;
  /** Field-staff referral origin (source "Field Staff"); '' otherwise. */
  fieldStaffId?: string;
  /** Sales agent who logged a Field Staff referral (audit only). */
  loggedByAgentId?: string;
  createdAt: string;
  updatedAt?: string;
  activities: Activity[];
  imageUrls?: string[];
  additionalRequirements?: EnquiryRequirement[];
  /** Manual line items (Item 1..N), shown in both Sales and Procurement views. */
  items?: EnquiryItem[];
  /** Procurement view only: true while the AI secure rewrite is still being
   *  prepared (pieces withheld until ready, client refetches on live event). */
  redactedPending?: boolean;
  /** Sent-revision marker: ISO instant when management reopened a `sent`
   *  enquiry for additional scope. While set, the row loops procurement →
   *  management → sent again. Cleared on the next mark-as-sent. */
  sentRevisionAt?: string;
  /** Conclude-revision verb (PATCH body only, never stored): closes an under-revision
   *  enquiry back to `sent` once every revision item is decided. */
  concludeRevision?: boolean;
  /** Live Zoho status for the linked estimate (from Estimate table, 5-min sync).
   *  Enriched by GET /api/enquiries list/single — no extra Zoho read, no AI.
   *  Legacy: the platform's OWN quote state below is the source of truth. */
  zohoStatus?: string | null;
  /** The platform's own quotation state for this enquiry (draft/issued/sent/
   *  accepted/declined). Enriched by the enquiry read; drives the status chip. */
  quoteStatus?: string | null;
  /** Quote number of that quotation (display only). */
  quoteNo?: string | null;
  /** Local quote id — opens the quote drawer from Lead Engine. */
  quoteId?: string | null;
  /** Live Zoho customer name for the linked estimate — used for mismatch chip
   *  against `clientCompany` (loosely normalized). */
  zohoCustomerName?: string | null;
}

export interface Comment {
  id: string;
  enquiryId: string;
  agentId: string;
  content: string;
  createdAt: string;
  parentId: string | null;
  replies?: Comment[];
  imageUrl?: string;
  /** Discussion scope: 'sales' (private) or 'procurement' (shared ops thread). */
  visibility?: 'sales' | 'procurement';
}

export interface StoredData {
  enquiries: Enquiry[];
  comments: Comment[];
  agents: Agent[];
}

// Stored enquiry sources — mirrors backend
// `founder-os_backend/src/modules/enquiries/types.ts` verbatim (guard
// `enquiry-sources` locks parity). `Marketing` is picker-only in
// EnquiryModal, never stored. Correct spelling: `WhatsApp`.
export const ENQUIRY_SOURCES = ["TL", "Incoming", "B2B", "Field Staff", "Email", "WhatsApp", "Meta"] as const;

const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Display label shared by Sales, Procurement and Management views:
 *  `Enquiry No 10 - 10 SEP TL` (daily counter, IST creation date, source). */
export function enquiryLabel(e: Pick<Enquiry, "dailyNo" | "createdAt" | "source">): string {
  const no = e.dailyNo === undefined || e.dailyNo === null ? "–" : String(e.dailyNo);
  let dd = "–", mon = "–––";
  const d = new Date(e.createdAt);
  if (!Number.isNaN(d.getTime())) {
    const ist = new Date(d.getTime() + (5 * 60 + 30) * 60 * 1000);
    dd = String(ist.getUTCDate()).padStart(2, "0");
    mon = MON[ist.getUTCMonth()] ?? "–––";
  }
  return `Enquiry No ${no} - ${dd} ${mon} ${e.source || "TL"}`;
}

/** Strict money parse for rate/markup/final inputs. Strips currency symbols,
 *  thousand separators and spaces first (mirrors the backend), so "₹1,200.50"
 *  parses as 1200.50. Still rejects empties (Number('') is 0!), hex,
 *  exponents, negatives and trailing words — margin math must never see junk. */
export function parseMoneyInput(v: string): number | null {
  const s = String(v ?? "").trim().replace(/[₹\s,]/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Signed variant for MARGIN % only: net/below-cost rates carry a negative
 *  margin (final below vendor cost). Same junk rejection, leading `-`
 *  accepted. Never use for prices (vendor rate, final ₹, expected) — those
 *  stay non-negative. Mirrors backend strictSignedNum. */
export function parseSignedMoneyInput(v: string): number | null {
  const s = String(v ?? "").trim().replace(/[₹\s,]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Human date chip for history sections: Today / Yesterday / 10 Sep (IST). */
export function historyDateChip(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = (t: number) => new Date(t + (5 * 60 + 30) * 60 * 1000).toISOString().slice(0, 10);
  const dd = day(d.getTime());
  if (dd === day(Date.now())) return "Today";
  if (dd === day(Date.now() - 86400000)) return "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

// Fully backend-driven (/api/enquiries) — no mock seed data. Agent identity
// resolves from the live roster + session email (see useEnquiryData).
export const INITIAL_ENQUIRIES: Enquiry[] = [];
export const INITIAL_COMMENTS: Comment[] = [];
