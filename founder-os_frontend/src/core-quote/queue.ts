// core-quote/queue.ts — board predicates for Sales → Quotes (pure).
// mirror: founder-os_backend/src/modules/core-quote/queues.ts (guard core-quote-queue)
// plus the landing-list model: ONE flat list of local quotes (no external source).
import { REGIONS } from "@/telecalling/regions";
import type { CoreQuote, QuoteStatus } from "./types";

interface ItemShape {
  name?: string;
  qty?: string;
  finalRate?: number;
  rateAvailable?: boolean;
  notAvailable?: boolean;
}

export const OPEN_QUOTE_STATUSES: readonly QuoteStatus[] = ["draft", "issued", "sent"];
export const isOpenQuote = (s: string): boolean => (OPEN_QUOTE_STATUSES as readonly string[]).includes(s);

export function isQuotableItem(it: ItemShape | null | undefined): boolean {
  if (!it || it.notAvailable) return false;
  return Number(it.finalRate) > 0 || it.rateAvailable === true;
}

export function isReadyToQuote(e: { items?: ItemShape[] | null }): boolean {
  const items = Array.isArray(e?.items) ? e.items : [];
  // Every line must be decided (priced / rate-available / not-available).
  // A fully not-available enquiry is still ready to quote: Sales opens the
  // drawer and adds the line(s) they are sending (Enquiry No 2 - 17 DEC TL).
  // An empty enquiry is never ready — the server refuses a zero-line quote.
  if (items.length === 0) return false;
  return items.every((it) => isQuotableItem(it) || it?.notAvailable === true);
}

/** True when the enquiry already carries a local quotation (any status) — the
 *  Create quotation affordance must hide. The server is the hard gate: a
 *  second quote is refused by `createFromEnquiry` (modules/core-quote/service.ts). */
export function hasLocalQuote(
  e: { quoteStatus?: string | null; quoteNo?: string | null; quoteId?: string | null } | null | undefined,
): boolean {
  return !!(String(e?.quoteId ?? "").trim() || String(e?.quoteNo ?? "").trim() || String(e?.quoteStatus ?? "").trim());
}

/** THE "Create quotation" gate: every line priced (or not available) and no
 *  local quote yet. The detail button and the Sales "Rates Ready" tab both
 *  use this, so they can never disagree. */
export function canCreateQuote(
  e: ({ items?: ItemShape[] | null } & { quoteStatus?: string | null; quoteNo?: string | null; quoteId?: string | null }) | null | undefined,
): boolean {
  return isReadyToQuote(e as any) && !hasLocalQuote(e as any);
}

export const STALE_AFTER_DAYS = 3;
export function isStaleQuote(lastNoteAt: string | null | undefined, createdAt: string, now = Date.now()): boolean {
  const t = Date.parse(String(lastNoteAt || createdAt || ""));
  if (!Number.isFinite(t)) return true;
  return Math.floor((now - t) / 86_400_000) >= STALE_AFTER_DAYS;
}

/** Badge label for a quote's status. */
export function quoteStatusLabel(q: Pick<CoreQuote, "status">): string {
  const base: Record<QuoteStatus, string> = { draft: "Draft", issued: "Issued", sent: "Sent", accepted: "Accepted", declined: "Declined" };
  return base[q.status] ?? q.status;
}

// ── Landing list (2026-12-09 v2: a floor-style block list, not columns) ────
/** Status tabs. `open` = every live quote (draft / issued / sent); `draft` is
 *  the dedicated tab for cloned drafts waiting to be sent. */
export type QuoteListTab = "open" | "draft" | "sent" | "accepted" | "declined";
export const UNMAPPED = "unmapped";
/** Business-unit chip key for a quote with no BU. mirror of the backend
 *  `UNMAPPED_ORG` (founder-os_backend/src/modules/sales-organizations/pure.ts). */
export const UNMAPPED_ORG = "unmapped";

export interface QuoteRow {
  key: string;
  quote: CoreQuote;
  region: string;
  /** Business-unit code stored on the quote ('' = none). */
  org: string;
  at: number;
  stale: boolean;
  value: number;
  /** Linked Enquiry's estimate number / enquiry number (backfilled lookups). */
  sourceEstimateNumber?: string;
  sourceEnquiryNumber?: string;
}

export interface QuoteList {
  rows: QuoteRow[];
  /** Rows per region chip for the active tab + search ('' = all, 'unmapped'). */
  regionCounts: Record<string, number>;
  /** Rows per business-unit chip for the active tab + search
   *  ('' = all, 'unmapped' = no unit). */
  orgCounts: Record<string, number>;
  /** Rows per tab for the active region + BU + search. */
  tabCounts: Record<QuoteListTab, number>;
  total: number;
  stale: number;
}

function hay(parts: unknown[]): string {
  return parts.map((v) => String(v ?? "").toLowerCase()).join(" ");
}

const KNOWN = new Set(REGIONS.map((r) => r.id as string));
const regionKey = (r: string) => (KNOWN.has(r) ? r : UNMAPPED);

const TAB_KEYS: readonly QuoteListTab[] = ["open", "draft", "sent", "accepted", "declined"];

/** One API quote row → board row (stale/value/region derivation). Shared by
 *  the server-paged Quotes board and the client list model. */
export function quoteRow(quote: CoreQuote, now = Date.now()): QuoteRow {
  const at = Date.parse(quote.lastNoteAt || quote.updatedAt || quote.createdAt) || 0;
  return {
    key: `q:${quote.id}`, quote, region: regionKey(String(quote.region ?? "")),
    org: String(quote.org ?? ""), at,
    stale: isOpenQuote(quote.status) && isStaleQuote(quote.lastNoteAt, quote.createdAt, now),
    value: Number(quote.total) || 0,
    sourceEstimateNumber: quote.sourceEstimateNumber || undefined,
    sourceEnquiryNumber: quote.sourceEnquiryNumber || undefined,
  };
}
function inTab(row: QuoteRow, tab: QuoteListTab): boolean {
  if (tab === "open") return isOpenQuote(row.quote.status);
  return row.quote.status === tab;
}

/** Every local quote, filtered by tab / region / business unit / search.
 *  Order: follow-up due first, then the most recently touched. */
export function buildQuoteList(
  quotes: CoreQuote[],
  opts: { tab: QuoteListTab; region: string; org?: string; query?: string }, now = Date.now(),
): QuoteList {
  const q = (opts.query ?? "").trim().toLowerCase();
  const orgFilter = opts.org ?? "";
  const all: QuoteRow[] = [];
  for (const quote of quotes) {
    if (q && !hay([quote.quoteNo, quote.clientName, quote.contactName, quote.createdBy, quote.soNumber]).includes(q)) continue;
    all.push(quoteRow(quote, now));
  }
  const regionCounts: Record<string, number> = { "": 0, [UNMAPPED]: 0 };
  for (const r of REGIONS) regionCounts[r.id] = 0;
  const orgCounts: Record<string, number> = { "": 0, [UNMAPPED_ORG]: 0 };
  const tabCounts = Object.fromEntries(TAB_KEYS.map((k) => [k, 0])) as Record<QuoteListTab, number>;
  for (const row of all) {
    if (inTab(row, opts.tab)) {
      regionCounts[""] += 1;
      regionCounts[row.region] = (regionCounts[row.region] ?? 0) + 1;
      orgCounts[""] += 1;
      const ok = row.org || UNMAPPED_ORG;
      orgCounts[ok] = (orgCounts[ok] ?? 0) + 1;
    }
    if ((!opts.region || row.region === opts.region) && (!orgFilter || (row.org || UNMAPPED_ORG) === orgFilter)) {
      for (const k of TAB_KEYS) if (inTab(row, k)) tabCounts[k] += 1;
    }
  }
  const rows = all
    .filter((row) => inTab(row, opts.tab) && (!opts.region || row.region === opts.region) && (!orgFilter || (row.org || UNMAPPED_ORG) === orgFilter))
    .sort((a, b) => Number(b.stale) - Number(a.stale) || b.at - a.at);
  return { rows, regionCounts, orgCounts, tabCounts, total: rows.reduce((s, r) => s + r.value, 0), stale: rows.filter((r) => r.stale).length };
}
