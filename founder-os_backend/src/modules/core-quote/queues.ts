// ─────────────────────────────────────────────────────────────────────────────
// modules/core-quote/queues.ts — which enquiries are ready to quote, which
// quotations sit on the board, and the per-item prefill (pure, no I/O).
//
// MIRROR: founder-os_frontend/src/core-quote/queue.ts (guard core-quote-queue).
//
// Price visibility (plan §5): the prefill projects ONLY the decided sales price
// (`finalRate`) plus Management's customer discount percentage. `rates[]`,
// `selectedVendor`, `markup` and vendor identity are never read into the
// output — a sales viewer gets a list/discount/net, not a margin.
// ─────────────────────────────────────────────────────────────────────────────
import { clampDiscount, listRateFromNet, parseQty, round2 } from './pure';
import { parseItemMedia, type ItemMedia } from '../../shared/item-media';
import type { CoreQuoteItem, QuoteStatus, RateSource } from './types';

interface ItemShape {
  name?: string;
  media?: ItemMedia[];
  qty?: string;
  spec?: string;
  finalRate?: number;
  /** Management's customer discount % (enquiry-items field). Forwarded to the
   *  quote as a real line discount so Sales sees list → discount → net. */
  finalDiscountPercent?: number;
  rateUnit?: string;
  rateAvailable?: boolean;
  notAvailable?: boolean;
}

/** Statuses that sit on the Quotation board (accepted/declined leave it). */
export const OPEN_QUOTE_STATUSES: readonly QuoteStatus[] = ['draft', 'issued', 'sent'];
export const isOpenQuote = (s: string): boolean => (OPEN_QUOTE_STATUSES as readonly string[]).includes(s);

/** A line the client can be quoted: management priced it, or it was marked
 *  rate-available (the agent prices it). Not-available lines are left out. */
export function isQuotableItem(it: ItemShape | null | undefined): boolean {
  if (!it || it.notAvailable) return false;
  return Number(it.finalRate) > 0 || it.rateAvailable === true;
}

/** Ready to quote = every line is decided (quotable or marked not available).
 *  A fully not-available enquiry is ready too: Sales opens the drawer and adds
 *  the line(s) they send (Enquiry No 2 - 17 DEC TL). An empty enquiry is never
 *  ready — `createFromEnquiry` refuses a zero-line quotation. */
export function isReadyToQuote(e: { items?: ItemShape[] | null }): boolean {
  const items = Array.isArray(e?.items) ? e.items : [];
  if (items.length === 0) return false;
  return items.every((it) => isQuotableItem(it) || it?.notAvailable === true);
}

/** True when the enquiry already carries a local quotation (any status) — the
 *  Create quotation affordance must hide. Mirrors FE `hasLocalQuote`. */
export function hasLocalQuote(
  e: { quoteStatus?: string | null; quoteNo?: string | null; quoteId?: string | null } | null | undefined,
): boolean {
  return !!(String(e?.quoteId ?? '').trim() || String(e?.quoteNo ?? '').trim() || String(e?.quoteStatus ?? '').trim());
}

/** Per-item prefill: management final + customer discount → rate-available
 *  (agent's own price, starts blank) — qty/unit parsed from the enquiry, spec
 *  as description. The discounted line nets exactly to Management's final:
 *  list = final ÷ (1 − d), so a ₹2100 vendor line at 20% off seeds
 *  rate 2100 · discount 20% → ₹1680. */
export function prefillItems(items: ItemShape[] | null | undefined, gstPct: number): Array<Omit<CoreQuoteItem, 'gstAmount' | 'amount'>> {
  const out: Array<Omit<CoreQuoteItem, 'gstAmount' | 'amount'>> = [];
  (Array.isArray(items) ? items : []).forEach((it, itemIndex) => {
    if (!isQuotableItem(it)) return;
    const { qty, unit } = parseQty(it.qty);
    const priced = Number(it.finalRate) > 0;
    const rateSource: RateSource = priced ? 'management' : 'rate-available';
    const net = priced ? round2(Number(it.finalRate)) : 0;
    // 100% off has no recoverable list rate (and a ₹0 line already expresses
    // it); keep those lines net with no discount rather than printing ∞.
    const asked = priced ? clampDiscount(it.finalDiscountPercent) : 0;
    const discountPct = asked > 0 && asked < 100 ? asked : 0;
    out.push({
      no: out.length + 1,
      itemIndex,
      name: String(it.name ?? '').trim().slice(0, 300),
      description: String(it.spec ?? '').trim().slice(0, 1000),
      media: parseItemMedia(it.media),
      qty: qty > 0 ? qty : 1,
      unit: String(it.rateUnit ?? '').trim().slice(0, 24) || unit,
      rate: priced ? listRateFromNet(net, discountPct) : 0,
      discountPct,
      gstPct,
      rateSource,
    });
  });
  return out;
}

/** Days since the last note (null = never) — the board's stale rule, same as
 *  Follow up's: quiet for 3+ days needs a follow-up. */
export const STALE_AFTER_DAYS = 3;
export function isStaleQuote(lastNoteAt: string | null | undefined, createdAt: string, now = Date.now()): boolean {
  const t = Date.parse(String(lastNoteAt || createdAt || ''));
  if (!Number.isFinite(t)) return true;
  return Math.floor((now - t) / 86_400_000) >= STALE_AFTER_DAYS;
}
