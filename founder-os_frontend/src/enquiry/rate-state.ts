// Pure sales-side status derivation for one enquiry (list row + detail
// header read the same answer). Sync, no fetch. Extracted verbatim from
// EnquiryRowItem so both surfaces stop re-deriving it inline.
import type { Enquiry } from "@/types";
import type { Tone } from "@/components/ui";
import { isOpenSpecFlag, isVisibleSpecFlag } from "@/enquiry/queue";
import { canCreateQuote } from "@/core-quote/queue";
import { revisionUndecidedItems } from "@/enquiry/revise";

export interface EnquiryRateState {
  label: string;
  tone: Tone;
  title?: string;
  /** Terminal "sent" — a local quote exists (or legacy rateStatus), never while
   *  the quoted row is back in Lead Stage for revision. */
  sent: boolean;
  /** Quoted enquiry currently back in Lead Stage for a revision. */
  revising: boolean;
  /** The platform's own quote status, lower-cased ('' when no quote yet). */
  quoteStatus: string;
  finalized: boolean;
  notAvailableCount: number;
  notAvailableTitle: string;
  noItems: boolean;
  /** Not sent and ≥24h old. level 0 = 24–48h … 3 = 96h+. */
  overdue: { label: string; level: number } | null;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Heading for one enquiry: the "Enquiry No …" label is ALWAYS the heading
 *  (founder ask 2026-11-20); the item title is a small subtitle, dropped when
 *  empty or just a repeat of the label — never the same number twice. */
export function enquiryHeading(enq: Enquiry, label: string): { heading: string; subtitle: string | null } {
  const title = String(enq.title ?? "").trim();
  const dup = !title || (squash(label) !== "" && squash(title).includes(squash(label)));
  return { heading: label, subtitle: dup ? null : title };
}

export function enquiryRateState(enq: Enquiry, now = Date.now()): EnquiryRateState {
  const items = enq.items ?? [];
  const rateStatus = enq.rateStatus ?? "";
  const hasRates = items.some((it) => (it.rates ?? []).length > 0);
  const finalized = rateStatus === "finalized";
  // The platform's OWN quote is the source of truth (2026-12-16): creating a
  // quotation marks the enquiry sent, and accepted/declined follow the quote.
  // Zoho status is retired — never read or displayed.
  const quoteStatus = String((enq as any)?.quoteStatus ?? "").toLowerCase();
  const quoteSent = quoteStatus === "sent" || quoteStatus === "issued" || quoteStatus === "accepted" || quoteStatus === "declined";
  // Open revision: the quoted row is back in Lead Stage (not terminal) — its
  // chip derives the normal Lead Stage status from the outstanding work.
  const revising = !!String((enq as any)?.sentRevisionAt ?? "").trim();
  const sent = !revising && (quoteSent || rateStatus === "sent");
  // Rate available / not available overrides the hold; resolved flags are audit trail only.
  const flagged = items.some((it) => isVisibleSpecFlag(it));
  const naItems = items.filter((it) => (it as any).notAvailable) as any[];
  const notAvailable = naItems.length > 0;
  const hasPartialRates = !finalized && !sent && items.some((it) => it.finalRate !== undefined && it.finalRate !== null);

  const createdMs = enq.createdAt ? new Date(enq.createdAt).getTime() : 0;
  // A revised row already had its quotation out — its age since creation is
  // not an overdue lead.
  const hours = !sent && !revising && createdMs ? Math.floor((now - createdMs) / 3600000) : 0;
  const overdue = !sent && !revising && hours >= 24
    ? { label: hours >= 48 ? `${Math.floor(hours / 24)}d overdue` : `${hours}h overdue`, level: Math.min(3, Math.floor((hours - 24) / 24)) }
    : null;

  // "Rates Ready" must mean the Create-quotation gate is open, not merely that
  // the header flag says finalized (a ₹0 / undecided line would otherwise read
  // ready while the button is hidden — Enquiry No 2 - 15 DEC TL, 2026-12-17).
  // A quoted row back in Lead Stage is ready once every revision line is
  // decided: Sales can then return it to Quote Stage.
  const quotable = canCreateQuote(enq as any);
  // A revision forces the header to `finalized` on open, so the status comes
  // from the item facts: unquoted lines await procurement; quoted/internal
  // lines await Management's decision; everything decided is ready to return.
  const revisingLoop = items.filter((it) => !isOpenSpecFlag(it) && !it.rateAvailable && !(it as any).notAvailable && !(it as any).internalRates);
  const revisingNeedsRates = revisingLoop.some((it) => ((it.rates ?? []).length === 0)
    && ((it as any).finalRate === undefined || (it as any).finalRate === null));
  const revisionReady = revising && items.length > 0 && revisionUndecidedItems(items).length === 0;
  const [label, tone]: [string, Tone] = revising
    // Fix Spec wins over Not Available so a spec ask is never masked.
    ? flagged ? ["Fix Spec", "danger"]
      : revisionReady ? ["Rates Ready", "success"]
      : revisingNeedsRates || items.length === 0 ? ["Awaiting rates", "neutral"]
      : ["Rating…", "warning"]
    : quoteStatus === "accepted" ? ["Accepted", "success"]
    : quoteStatus === "declined" ? ["Declined", "danger"]
    : sent ? ["Sent", "sky"]
    // Fix Spec wins over Not Available so a spec ask is never masked.
    : flagged ? ["Fix Spec", "danger"]
    : finalized && quotable ? ["Rates Ready", "success"]
    : finalized ? ["Needs rate", "warning"]
    : notAvailable ? ["Not Available", "neutral"]
    : hasPartialRates ? ["Partial rates", "warning"]
    : hasRates ? ["Rating…", "warning"]
    : ["Awaiting rates", "neutral"];

  return {
    label, tone,
    sent, revising, quoteStatus, finalized,
    notAvailableCount: naItems.length,
    notAvailableTitle: naItems.map((it) => `${it.name || "Item"}${it.notAvailableReason ? `: ${it.notAvailableReason}` : ""}`).join(" · "),
    noItems: items.length === 0,
    overdue,
  };
}
