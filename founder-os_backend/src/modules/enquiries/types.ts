// types.ts — enquiry domain types + identity helpers.
//
// Extracted from store.ts (no behavior change). Single home for the row
// shape, line-item shape, comment shape, thread shape, and the daily-number
// / label helpers shared by Sales → Procurement → Management.
// Stored enquiry sources (single home — frontend `src/types/index.ts`
// mirrors this list verbatim; guard `enquiry-sources` locks parity).
// Removed `AI` (founder decision — never offered on new enquiries); legacy
// `AI` rows in D1 keep rendering, new writes normalize to `TL`.
// `Marketing` is picker-only in EnquiryModal and never stored — the saved
// source is the channel itself (`Email` / `WhatsApp` / `Meta`) so the label
// reads `Enquiry No 3 - 19 NOV Meta`. Correct spelling: `WhatsApp`.
import type { ItemMedia } from '../../shared/item-media';

export const ENQUIRY_SOURCES = ["TL", "Incoming", "B2B", "Field Staff", "Email", "WhatsApp", "Meta"] as const;

export function normalizeEnquirySource(v: unknown): string {
  const s = String(v ?? "TL").trim();
  return (ENQUIRY_SOURCES as readonly string[]).includes(s) ? s : "TL";
}

/** IST calendar-day key (YYYY-MM-DD) — the daily counter resets on this. */
export function istDayKey(d: Date = new Date()): string {
  const ist = new Date(d.getTime() + (5 * 60 + 30) * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

/** UTC bounds of one IST calendar day — [startIso, endIso) over createdAt.
 * The daily sequence is an IST-day series, so the numbering control scopes
 * every read and rewrite to exactly the rows this range returns. */
export function istDayBounds(dayKey: string): { startIso: string; endIso: string } {
  const startMs = new Date(`${dayKey}T00:00:00.000+05:30`).getTime();
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(startMs + 24 * 60 * 60 * 1000).toISOString(),
  };
}

const MON3 = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Display label shared by Sales/Procurement/Management:
 *  `Enquiry No 10 - 10 SEP TL` (daily counter, IST creation date, source). */
export function enquiryLabelText(dailyNo: number | null | undefined, createdAtISO: string, source: string): string {
  const no = dailyNo === undefined || dailyNo === null ? "–" : String(dailyNo);
  let dd = "–", mon = "–––";
  const d = new Date(createdAtISO);
  if (!Number.isNaN(d.getTime())) {
    const ist = new Date(d.getTime() + (5 * 60 + 30) * 60 * 1000);
    dd = String(ist.getUTCDate()).padStart(2, "0");
    mon = MON3[ist.getUTCMonth()] ?? "–––";
  }
  return `Enquiry No ${no} - ${dd} ${mon} ${source || "TL"}`;
}

/** Next daily sequence number: max dailyNo already assigned today (IST) + 1. */
export function nextDailyNo(existing: Array<{ createdAt?: string; dailyNo?: number | null }>, now: Date = new Date()): number {
  const today = istDayKey(now);
  let max = 0;
  for (const e of existing) {
    if (!e?.createdAt) continue;
    const dt = new Date(e.createdAt);
    if (Number.isNaN(dt.getTime()) || istDayKey(dt) !== today) continue;
    const n = Number((e as any).dailyNo ?? 0);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max + 1;
}

export interface EnquiryRequirement {
  text: string;
  imageUrl?: string;
}

/** One purchasable line item AI-split from the unstructured description. */
export type EnquiryMedia = ItemMedia;

export interface EnquiryItemRate {
  vendor: string;
  rate: number;
  /** Per-quote size (e.g. "8 x 32") — each vendor quotes their own size;
   *  shown on every rate row in procurement + management views. */
  size?: string;
  discountPercent?: number;
  description?: string;
  /** Only the selected vendor's salesNote is forwarded to sales. */
  salesNote?: string;
  sharedWithSales?: boolean;
  sharedFinalRate?: number;
  specSame?: boolean;
  specDiff?: string;
  references?: EnquiryMedia[];
  quotedAt?: string;
  /** Server-set marker on a sales payload row whose vendor name was stripped
   *  (`stripMarginFields` with `hideRequests`): the decided quote and the
   *  management-shared alternates. It is what the client filters on — a
   *  stripped row has no vendor name left to identify it by. Never stored. */
  anonymous?: boolean;
}

export interface AiInferredProduct {
  id: string;
  name: string;
  category: string;
}

export interface EnquiryItem {
  name: string;
  qty: string;
  spec: string;
  media: EnquiryMedia[];
  category?: string;
  verbatim?: string;
  rates?: EnquiryItemRate[];
  selectedVendor?: string;
  selectedRateIdx?: number;
  markup?: number;
  finalRate?: number;
  /** Sales-facing unit of the final rate ("pc", "mtr", "kg"). Management-owned
   * override; empty = sales falls back to the decided quote's own `size`. Text
   * only — never a vendor, rate or markup. */
  rateUnit?: string;
  finalDiscountPercent?: number;
  /** Vendor's discount % snapshot when the decision was saved (management
   *  only). Kept so the decided rate can always show what discount the quote
   *  carried even if the quote row is later edited. */
  finalVendorDiscountPercent?: number;
  /** Set when management reviewed a missing customer discount and chose not
   *  to pass the vendor discount on (hides the item from the review list). */
  discountReviewSkippedAt?: string;
  finalizedAt?: string;
  rateAvailable?: boolean;
  /** Why the rate is available without vendor quotes (Procurement's
   *  "Refer to price list"). Shown to Sales/Management; cleared with
   *  `rateAvailable`. */
  rateAvailableNote?: string;
  /** ISO instant `rateAvailable` was last turned on (server-stamped). */
  rateAvailableAt?: string;
  notAvailable?: boolean;
  notAvailableReason?: string;
  notAvailableAt?: string;
  internalRates?: boolean;
  internalRatesAt?: string;
  /** Deterministic loop records (spec flags, queries, rate requests,
   *  not-available asks, notes). The ONLY loop mechanism — queues read
   *  holder + status, never inference. See loops.ts. */
  loops?: LoopRecord[];
  /** Client → server loop verbs (open/answer/forward/withdraw/reject).
   *  Validated + applied in normalizeItemWrites, never persisted. */
  loopOpen?: { kind: LoopKind; text: string; media?: EnquiryMedia[] };
  loopAnswer?: { id: string; text: string; media?: EnquiryMedia[] };
  /** Forward a query, or transmit a procurement spec draft to Sales after
   *  management confirms/edits it. */
  loopForward?: { id: string; to: LoopParty; text?: string; media?: EnquiryMedia[] };
  loopWithdraw?: { id: string };
  loopReject?: { id: string; text?: string };
  aiPending?: boolean;
  /** Stable AI-intake row id pairing stored rows to a router split (phase 1 → phase 2). */
  lineId?: string;
  /** Matched Product Line product id (AI-validated or user-picked). */
  productId?: string;
  /** Ambiguous-item candidates from the AI resolver (validated active products);
   *  shown to sales as "AI inferred products" — pick one or mark unclassified. */
  aiInferredProducts?: AiInferredProduct[];
  /** Sales explicitly kept this item unclassified (hides the inferred picker;
   *  re-intake/reclassify skip it). */
  classificationMarked?: 'unclassified';
  /** Latest AI required-spec verification remark for the chosen product. */
  aiSpecRemark?: string;
  /** ISO instant of the latest AI spec verification. */
  aiSpecCheckedAt?: string;
  expectedRate?: number;
  expectedNote?: string;
  /** KYP grounding: canonical product name inferred by Call-2 lookup (verbatim preserved in `name`/`verbatim`). */
  kypItem?: string;
  /** Per-item spec completeness against KYP required_attributes. */
  kypMissing?: string[];
  kypComplete?: boolean;
  /** Server-only extraction against the resolved product's live spec keys. */
  specValues?: Record<string, import('../../automations/product-line/kyp-schema').SpecValue>;
  /** Outstanding amendment on an already-quoted enquiry (management panel
   *  stage strip). Set at the write that caused it, cleared when the item is
   *  decided (or, for 'spec_revised', when procurement lands the revised
   *  rate). Distinguishes the two cases a bare "no rate" cannot:
   *    'new_line'    - a line added after the enquiry went out; procurement
   *                    must SOURCE a fresh rate.
   *    'spec_revised'- the spec changed on a line that already carried a
   *                    rate; procurement must REVISE that rate.
   *  Mirror: frontend/src/types.ts (guard `enquiry-variation-tag`). */
  variation?: 'new_line' | 'spec_revised';
}

/** Who acts in the enquiry loops. */
export type LoopParty = 'sales' | 'procurement' | 'management';

/** Legacy thread entry (read-only bridge): old rows carry free-form threads;
 *  new code never writes them — migrateItemLoops converts them to records.
 *  Kept so old payloads still parse. */
export type FlagThreadBy = 'sales' | 'procurement' | 'management';
export type FlagThreadKind = 'flag' | 'remark' | 'fix' | 'request' | 'quoted';

export interface FlagThreadEntry {
  by: FlagThreadBy;
  kind: FlagThreadKind;
  text: string;
  at: string;
  media?: EnquiryMedia[];
}

/** Deterministic per-item loop record. Every back-and-forth — spec flags,
 *  sales queries, rate requests, not-available asks, notes — is an explicit
 *  record with a holder (who must act) and a status. Queues read ONLY these
 *  fields; no last-entry inference, so a message for one desk can never
 *  surface in another's queue. */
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
  /** The ask / flag / note text. */
  text: string;
  media?: EnquiryMedia[];
  openedBy: LoopParty;
  openedAt: string;
  /** Sole routing signal: this desk must act next. */
  holder: LoopParty;
  status: LoopStatus;
  answer?: { text: string; media?: EnquiryMedia[]; by: LoopParty; at: string };
  /** Query forwards (management → procurement → back). */
  forwarded?: { by: LoopParty; at: string; from: LoopParty; to: LoopParty };
  closedAt?: string;
  /** Internal bookkeeping (late-quote notes, union notes): hidden from sales. */
  internal?: boolean;
  /** Raised by the AI required-spec check during intake, not by a desk. */
  origin?: 'ai';
  /** Product Line guide attrKey this AI flag asks for. */
  specKey?: string;
  /** Product Line product id this AI flag belongs to (idempotency key). */
  specProductId?: string;
  /** One consolidated AI spec flag lists every required spec line by line;
   *  each line carries its own answer (partial answers keep the flag open). */
  specItems?: AiSpecItem[];
}

export interface Enquiry {
  id: string;
  estNumber: string;
  /** Zoho Books org of the linked estimate (BUI + DPG share EST numbers).
   *  '' = untagged/legacy, read as the most-recent estimate's org. */
  organizationId: string;
  dailyNo: number | null;
  source: string;
  enquiryNumber: string;
  sourceLead: string;
  location: string;
  clientCompany: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  /** Procurement workflow stage: '' | rate_pending | rates_received | finalized | sent. */
  rateStatus: string;
  /** Explicit procurement handoff: ISO instant of "Submit to Management". */
  procurementSubmittedAt: string;
  /** Sent-revision marker: ISO instant when management reopened a `sent`
   *  enquiry for additional scope. While set, Zoho non-draft does NOT
   *  auto-promote/conclude — new items loop procurement → management → sent.
   *  Cleared on the next mark-as-sent. '' = no open revision. */
  sentRevisionAt: string;
  assignedAgentId: string;
  /** Field-staff referral origin (source "Field Staff"); '' otherwise. */
  fieldStaffId?: string;
  /** Sales agent who logged a Field Staff referral (audit only); '' otherwise. */
  loggedByAgentId?: string;
  createdAt: string;
  updatedAt: string;
  imageUrls: string[];
  activities: EnquiryActivity[];
  additionalRequirements: EnquiryRequirement[];
  items: EnquiryItem[];
  /** Write-maintained search identity (migration 0058): lowercased scalars +
   *  description prefix + item names/specs/qtys + vendor names. Never served
   *  to clients — the search path LIKEs this one tight column instead of
   *  sweeping the `items` JSON (megabytes of base64) + `description`. */
  searchText?: string;
}

export interface EnquiryActivity {
  id: string;
  type: "creation" | "assignment" | "status_change";
  text: string;
  timestamp: string;
  agentId?: number;
}

export type CommentVisibility = 'sales' | 'procurement';

export interface EnquiryComment {
  id: string;
  enquiryId: string;
  agentId: number;
  content: string;
  createdAt: string;
  parentId: string | null;
  imageUrl?: string;
  visibility?: CommentVisibility;
}

export interface EnquiryStore {
  listEnquiries(): Promise<Enquiry[]>;
  /** Sales Lead Engine queue, queried narrowly instead of scanning every row:
   *  every Lead Stage enquiry (no quotation yet / back for revision) plus the newest
   *  quoted rows (capped). Mirror of `isSalesPendingEnquiry` + the Sales
   *  "Quotation created" stage; used by `salesQueueList`. */
  listSalesQueue(quotedLimit?: number): Promise<{ pending: Enquiry[]; quoted: Enquiry[] }>;
  /** Database-maintained change counter (mig 0251 triggers on Enquiry +
   *  Estimate). Null when unavailable (non-D1 runtimes / table missing). */
  dataRevision?(): Promise<number | null>;
  /** Enquiries written (or whose quotation was) after `rev`, at most `max`
   *  ids (mig 0275 triggers). Null = unknown, read the whole table. */
  changedEnquiryIds?(rev: number, max: number): Promise<string[] | null>;
  /** Live rows for these ids; deleted ones are simply absent. */
  listEnquiriesByIds?(ids: string[]): Promise<Enquiry[]>;
  listEnquiriesPaged(offset: number, limit: number): Promise<{ rows: Enquiry[]; total: number }>;
  /** Keyset page newest-first: rows strictly older than the cursor
   *  (createdAt, id). Null cursor = first page. nextCursor null = exhausted.
   *  Flat cost per page — OFFSET would bill skipped rows on D1. */
  listEnquiriesCursor(
    cursor: { createdAt: string; id: string } | null,
    limit: number,
  ): Promise<{ rows: Enquiry[]; nextCursor: string | null }>;
  /** Server search newest-first (EST no., enquiry no., client/contact,
   *  title, description, item/vendor text). Capped — refine to narrow.
   *  Optional agent/source scope keeps the top-50 cap on the filtered slice. */
  searchEnquiries(query: string, limit: number, filters?: { agentId?: string; source?: string }): Promise<{ rows: Enquiry[]; hasMore: boolean }>;
  listCommentsFor(enquiryIds: string[]): Promise<EnquiryComment[]>;
  allocateDailyNo(now?: Date): Promise<number>;
  /** The day's allocated counter (Setting `enquiry:daily:<day>`); 0 = none. */
  dailyCounter(dayKey: string): Promise<number>;
  /** Point the day's counter so the NEXT allocation returns `next`. */
  setDailyNext(dayKey: string, next: number): Promise<void>;
  /** Numbered rows created on that IST day, oldest first (numbering control). */
  listDayNumbers(dayKey: string): Promise<Array<{ id: string; dailyNo: number; source: string; createdAt: string }>>;
  /** Rewrite sequence numbers (Sales Controller rebase — one batched write). */
  setDailyNos(rows: Array<{ id: string; dailyNo: number }>): Promise<void>;
  getEnquiry(id: string): Promise<Enquiry | null>;
  createEnquiry(data: Omit<Enquiry, "id" | "createdAt" | "updatedAt">): Promise<Enquiry>;
  /** `expect` = the `updatedAt` the change was computed from; a row that moved
   *  since throws StaleWriteError. Items are only ever written with it
   *  (fresh-write.ts). */
  updateEnquiry(id: string, updates: Partial<Omit<Enquiry, "id" | "createdAt">>, opts?: { expect?: string }): Promise<Enquiry | null>;
  listComments(enquiryId: string): Promise<EnquiryComment[]>;
  addComment(data: Omit<EnquiryComment, "id" | "createdAt">): Promise<EnquiryComment>;
  listAllComments(): Promise<EnquiryComment[]>;
  /** Sales-roster attribution lookup (Field Staff referral validation). */
  getStaffAttribution(id: string): Promise<{
    id: string; name: string; region: string; type: string;
    deleted: boolean; absentSince: string | null;
  } | null>;
}

/** Max rows one cursor page may return. Stores AND the route clamp to this
 *  (founder ask 2026-11-20: Sales board first load = 500; newest 500 rows ≈
 *  17 MB raw before the list strips media). Default page stays 100. */
export const ENQUIRY_CURSOR_MAX = 500;

// ── Cursor codec: opaque keyset token for queue pagination ───────────────
// Worker-safe (btoa/atob, no Buffer). Fail-open: malformed → null → first page.
export function encodeEnquiryCursor(createdAt: string, id: string): string {
  return btoa(`${createdAt}|${id}`).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeEnquiryCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const b64 = String(cursor || "").replace(/-/g, "+").replace(/_/g, "/");
    const raw = atob(b64);
    const i = raw.indexOf("|");
    if (i <= 0) return null;
    const createdAt = raw.slice(0, i);
    const id = raw.slice(i + 1);
    if (!createdAt || !id) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}
