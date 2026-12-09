// core-quote/queue.ts — board predicates for Sales → Quotation (pure).
// mirror: founder-os_backend/src/modules/core-quote/queues.ts (guard core-quote-queue)
// plus the landing-list model: app quotations AND Zoho-sent estimates that no
// app quotation is linked to (Zoho stays live, read-only), one flat list.
import type { Estimate } from "@/components/zoho/types";
import { REGIONS } from "@/telecalling/regions";
import { lastCommentAt, isStale as isStaleEstimate } from "@/follow-up/board";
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
  if (!items.some(isQuotableItem)) return false;
  return items.every((it) => isQuotableItem(it) || it?.notAvailable === true);
}

export const STALE_AFTER_DAYS = 3;
export function isStaleQuote(lastNoteAt: string | null | undefined, createdAt: string, now = Date.now()): boolean {
  const t = Date.parse(String(lastNoteAt || createdAt || ""));
  if (!Number.isFinite(t)) return true;
  return Math.floor((now - t) / 86_400_000) >= STALE_AFTER_DAYS;
}

/** Badge label: an app quotation the client also got from Zoho reads "Sent (Zoho)". */
export function quoteStatusLabel(q: Pick<CoreQuote, "status" | "zohoStatus" | "zohoEstimateId">): string {
  const base: Record<QuoteStatus, string> = { draft: "Draft", issued: "Issued", sent: "Sent", accepted: "Accepted", declined: "Declined" };
  const z = String(q.zohoStatus || "").toLowerCase();
  if (q.zohoEstimateId && (q.status === "draft" || q.status === "issued" || q.status === "sent") && z && z !== "draft") {
    return z === "sent" ? "Sent (Zoho)" : `${z[0].toUpperCase()}${z.slice(1)} (Zoho)`;
  }
  return base[q.status] ?? q.status;
}

// ── Landing list (2026-12-09 v2: a floor-style block list, not columns) ────
/** Status tabs on the Quotation landing. `open` = every live quote, app + Zoho. */
export type QuoteListTab = "open" | "draft" | "issued" | "sent" | "zoho" | "accepted" | "declined";
export const UNMAPPED = "unmapped";

export type QuoteRow =
  | { kind: "app"; key: string; quote: CoreQuote; region: string; at: number; stale: boolean; value: number }
  | { kind: "zoho"; key: string; estimate: Estimate; region: string; at: number; stale: boolean; value: number };

export interface QuoteList {
  rows: QuoteRow[];
  /** Rows per region chip for the active tab + search ('' = all, 'unmapped'). */
  regionCounts: Record<string, number>;
  /** Rows per tab for the active region + search. */
  tabCounts: Record<QuoteListTab, number>;
  total: number;
  stale: number;
}

function hay(parts: unknown[]): string {
  return parts.map((v) => String(v ?? "").toLowerCase()).join(" ");
}

const KNOWN = new Set(REGIONS.map((r) => r.id as string));
const regionKey = (r: string) => (KNOWN.has(r) ? r : UNMAPPED);

function tabOf(row: QuoteRow): QuoteListTab {
  return row.kind === "zoho" ? "zoho" : row.quote.status;
}
function inTab(row: QuoteRow, tab: QuoteListTab): boolean {
  if (tab === "open") return row.kind === "zoho" || isOpenQuote(row.quote.status);
  return tabOf(row) === tab;
}

/** App quotations (any status) + Zoho-`sent` estimates no app quotation links
 *  to (Zoho stays live, read-only), filtered by tab / region / search.
 *  Order: follow-up due first, then the most recently touched. */
export function buildQuoteList(
  quotes: CoreQuote[], estimates: Estimate[],
  opts: { tab: QuoteListTab; region: string; query?: string }, now = Date.now(),
): QuoteList {
  const q = (opts.query ?? "").trim().toLowerCase();
  const linked = new Set(quotes.map((x) => x.zohoEstimateId).filter(Boolean));
  const all: QuoteRow[] = [];
  for (const quote of quotes) {
    if (q && !hay([quote.quoteNo, quote.clientName, quote.contactName, quote.createdBy, quote.soNumber]).includes(q)) continue;
    const at = Date.parse(quote.lastNoteAt || quote.updatedAt || quote.createdAt) || 0;
    const open = isOpenQuote(quote.status);
    all.push({ kind: "app", key: `q:${quote.id}`, quote, region: regionKey(quote.region), at, stale: open && isStaleQuote(quote.lastNoteAt, quote.createdAt, now), value: Number(quote.total) || 0 });
  }
  for (const e of estimates) {
    if (String(e.status).toLowerCase() !== "sent" || linked.has(e.estimateId)) continue;
    if (q && !hay([e.estimateNumber, e.customerName, e.contactName, e.location, e.leadOf, e.classification?.salesAgent]).includes(q)) continue;
    all.push({ kind: "zoho", key: `z:${e.estimateId}`, estimate: e, region: regionKey(String((e as any).region ?? "")), at: lastCommentAt(e) ?? 0, stale: isStaleEstimate(e, now), value: Number(e.total) || 0 });
  }
  const regionCounts: Record<string, number> = { "": 0, [UNMAPPED]: 0 };
  for (const r of REGIONS) regionCounts[r.id] = 0;
  const tabCounts: Record<QuoteListTab, number> = { open: 0, draft: 0, issued: 0, sent: 0, zoho: 0, accepted: 0, declined: 0 };
  for (const row of all) {
    if (inTab(row, opts.tab)) { regionCounts[""] += 1; regionCounts[row.region] = (regionCounts[row.region] ?? 0) + 1; }
    if (!opts.region || row.region === opts.region) {
      tabCounts[tabOf(row)] += 1;
      if (inTab(row, "open")) tabCounts.open += 1;
    }
  }
  const rows = all
    .filter((row) => inTab(row, opts.tab) && (!opts.region || row.region === opts.region))
    .sort((a, b) => Number(b.stale) - Number(a.stale) || b.at - a.at);
  return { rows, regionCounts, tabCounts, total: rows.reduce((s, r) => s + r.value, 0), stale: rows.filter((r) => r.stale).length };
}
