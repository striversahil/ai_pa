// enquiry/stage.ts — WHICH review stage an enquiry is in, and WHY a quoted
// one came back (management panel, founder ask 2026-12-16; corrected
// 2026-12-21: Enquiry No 3 - 16 DEC TL had every line priced but no quotation,
// yet appeared in Quote Stage Review).
//
// Two stages answer where THIS enquiry is and whose move it is:
//
//   lead  — no quotation exists yet (prices/spec fixes still being acquired,
//           or every line is ready and Sales must create the quote), OR a
//           quoted enquiry was pulled back from Quote Stage for a revision.
//   quote — a quotation exists and no revision is open: send, amend and close
//           the document.
//
// Quote Stage requires an actual quotation (local quote state or a legacy
// `rateStatus='sent'`), NEVER merely `isReadyToQuote`. Ready-to-quote rows
// without a quote stay in Lead Stage; the Sales Lead Engine's "Rates Ready"
// lens keeps using `canCreateQuote` (isReadyToQuote && !hasLocalQuote).
//
// Revision moves a quoted enquiry back to Lead Stage (`sentRevisionAt` marker):
// Sales queries, appended lines and late quotes open it; concluding it clears
// the marker and returns the row to Quote Stage. There is no separate "Under
// revision" status — the row simply sits in Lead Stage and derives its normal
// lead status from its outstanding work.
//
// mirror: founder-os_backend/src/modules/enquiries/queues.ts#enquiryStage
// (guard management-stage-split) — change both together.
import { hasLocalQuote } from "@/core-quote/queue";
import { isDeadRequirement, isSentReopened, openLoops } from "./queue";

export type ReviewStage = "lead" | "quote";

export const STAGE_LABEL: Record<ReviewStage, string> = {
  lead: "Lead Stage Review",
  quote: "Quote Stage Review",
};

export const STAGE_HINT: Record<ReviewStage, string> = {
  lead: "No quotation yet, or back from Quote Stage for revision — prices, spec fixes and decisions.",
  quote: "Quotation created — amend, send and close it.",
};

type StageEnquiry = {
  items?: any[] | null;
  rateStatus?: string | null;
  quoteStatus?: string | null;
  quoteNo?: string | null;
  quoteId?: string | null;
  sentRevisionAt?: string | null;
};

/** Legacy SENT marker: the quotation was prepared even when the row predates
 *  local quote links. */
export function isSent(e: StageEnquiry | null | undefined): boolean {
  return String((e as any)?.rateStatus ?? "") === "sent";
}

/** Stage of an enquiry: Quote once a quotation exists, unless an open revision
 *  has moved it back to Lead Stage. */
export function enquiryStage(e: StageEnquiry | null | undefined): ReviewStage {
  if (isSentReopened((e ?? {}) as any)) return "lead";
  if (isSent(e)) return "quote";
  return hasLocalQuote(e) ? "quote" : "lead";
}

/** Quote Stage row whose local quotation is still under review (draft/issued,
 *  or a linked quote without a status). Sent / accepted / declined quotes are
 *  completed, and a dead requirement is never active. */
export function isQuoteUnderReview(e: StageEnquiry | null | undefined): boolean {
  if (enquiryStage(e) !== "quote") return false;
  if (isDeadRequirement((e ?? {}) as any)) return false;
  const status = String((e as any)?.quoteStatus ?? "").trim().toLowerCase();
  if (status === "draft" || status === "issued") return true;
  if (status === "sent" || status === "accepted" || status === "declined") return false;
  return !isSent(e) && !!String((e as any)?.quoteId ?? "").trim();
}

export interface VariationSummary {
  /** Lines added after the enquiry went out — procurement must SOURCE a rate. */
  newLine: number;
  /** Spec changed on an already-quoted line — procurement must REVISE a rate. */
  specRevised: number;
  /** Priced-but-undecided items: management owes the decision. */
  awaitingDecision: number;
  /** Items procurement still has to quote. */
  ratesAwaiting: number;
  /** Items held on a spec ask: sales must clarify before anyone can price them. */
  fixSpec: number;
  /** Open client/sales queries on this enquiry. */
  queries: number;
}

const hasOpen = (it: any, kind: string): boolean => openLoops(it, kind as any).length > 0;

/** Everything still outstanding on ONE enquiry, in the desk own words.
 *  Pure + sync; counts are per ITEM unless noted. */
export function variationSummary(e: StageEnquiry | null | undefined): VariationSummary {
  const items = Array.isArray(e?.items) ? e.items : [];
  let newLine = 0;
  let specRevised = 0;
  let awaitingDecision = 0;
  let ratesAwaiting = 0;
  let fixSpec = 0;
  let queries = 0;
  for (const it of items) {
    if (!it) continue;
    if (it.variation === "new_line") newLine += 1;
    if (it.variation === "spec_revised") specRevised += 1;
    if (hasOpen(it, "query")) queries += 1;
    if (hasOpen(it, "spec")) { fixSpec += 1; continue; }
    const bypassed = !!it.rateAvailable || !!it.notAvailable || !!it.internalRates;
    if (bypassed) continue;
    const rates = Array.isArray(it.rates) ? it.rates : [];
    if (it.finalRate === undefined || it.finalRate === null) {
      if (rates.length > 0) awaitingDecision += 1;
      else ratesAwaiting += 1;
    }
  }
  return { newLine, specRevised, awaitingDecision, ratesAwaiting, fixSpec, queries };
}

/** True when nothing is owed on the enquiry (used to suppress the empty strip). */
export function noVariation(v: VariationSummary): boolean {
  return !v.newLine && !v.specRevised && !v.awaitingDecision && !v.ratesAwaiting && !v.fixSpec && !v.queries;
}

const plural = (n: number, one: string, many = one + "s") => n + " " + (n === 1 ? one : many);

/** The strip text: why this enquiry is on the desk, in plain English. */
export function variationText(v: VariationSummary): string {
  const bits: string[] = [];
  if (v.newLine) bits.push(plural(v.newLine, "new line"));
  if (v.specRevised) bits.push(plural(v.specRevised, "spec revision"));
  if (v.fixSpec) bits.push(plural(v.fixSpec, "item") + " to fix spec");
  if (v.ratesAwaiting) bits.push(plural(v.ratesAwaiting, "item") + " rates awaiting");
  if (v.awaitingDecision) bits.push(plural(v.awaitingDecision, "awaiting decision"));
  if (v.queries) bits.push(plural(v.queries, "open query", "open queries"));
  return bits.join(" · ");
}