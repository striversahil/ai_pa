// core-quote/queue.ts — board predicates for Sales → Quotation (pure).
// mirror: founder-os_backend/src/modules/core-quote/queues.ts (guard core-quote-queue)
// plus the board model: region columns holding app quotations AND Zoho-sent
// estimates that no app quotation is linked to (Zoho stays live, read-only).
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

export type BoardCard =
  | { kind: "app"; key: string; quote: CoreQuote; at: number; stale: boolean; value: number }
  | { kind: "zoho"; key: string; estimate: Estimate; at: number; stale: boolean; value: number };

export interface BoardColumn {
  id: string;
  label: string;
  name: string;
  cards: BoardCard[];
  total: number;
  stale: number;
}

function hay(parts: unknown[]): string {
  return parts.map((v) => String(v ?? "").toLowerCase()).join(" ");
}

/** Region columns (R1–R4 + Unmapped), stalest follow-up first. */
export function buildBoard(quotes: CoreQuote[], estimates: Estimate[], query = "", now = Date.now()): BoardColumn[] {
  const q = query.trim().toLowerCase();
  const linked = new Set(quotes.map((x) => x.zohoEstimateId).filter(Boolean));
  const cards: Array<BoardCard & { region: string }> = [];
  for (const quote of quotes) {
    if (!isOpenQuote(quote.status)) continue;
    if (q && !hay([quote.quoteNo, quote.clientName, quote.contactName, quote.createdBy]).includes(q)) continue;
    const at = Date.parse(quote.lastNoteAt || quote.createdAt) || 0;
    cards.push({ kind: "app", key: `q:${quote.id}`, quote, at, stale: isStaleQuote(quote.lastNoteAt, quote.createdAt, now), value: Number(quote.total) || 0, region: quote.region });
  }
  for (const e of estimates) {
    if (String(e.status).toLowerCase() !== "sent" || linked.has(e.estimateId)) continue;
    if (q && !hay([e.estimateNumber, e.customerName, e.contactName, e.location, e.leadOf, e.classification?.salesAgent]).includes(q)) continue;
    cards.push({ kind: "zoho", key: `z:${e.estimateId}`, estimate: e, at: lastCommentAt(e) ?? -1, stale: isStaleEstimate(e, now), value: Number(e.total) || 0, region: String((e as any).region ?? "") });
  }
  const defs = [...REGIONS.map((r) => ({ id: r.id as string, label: r.id as string, name: r.name })), { id: "", label: "Unmapped", name: "No region yet" }];
  const known = new Set(REGIONS.map((r) => r.id as string));
  return defs.map((d) => {
    const mine = cards.filter((c) => (d.id ? c.region === d.id : !known.has(c.region))).sort((a, b) => a.at - b.at);
    return { ...d, cards: mine, total: mine.reduce((s, c) => s + c.value, 0), stale: mine.filter((c) => c.stale).length };
  });
}
