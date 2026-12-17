// enquiry/stage.ts — WHICH review stage an enquiry is in, and WHY a quoted
// one came back (management panel, founder ask 2026-12-16).
//
// The Review Queue used to be one flat button bar (Active / Queries / Pending
// from Sales / Pending from Procurement / History). It could not answer the
// only question the desk actually has: where is THIS enquiry, and whose move
// is it? Two stages replace that bar —
//
//   lead  — the enquiry is still acquiring prices (spec fixes, rates awaited,
//           management decisions). Nothing can be quoted yet.
//   quote — every item is priced, so the work is the document: create, send,
//           accept or decline.
//
// The boundary is isReadyToQuote — the SAME predicate that lights up
// "Create Quotation". An enquiry never gets a stage the product does not
// already act on.
//
// An amendment on a quoted enquiry (client asks about a rate, adds a product,
// or changes a spec) does NOT move it back to lead: it is still the same
// quotation being amended. variationSummary reports the outstanding work
// instead, including which desk holds it and whether it needs a NEW rate or a
// REVISED one.
//
// mirror: founder-os_backend/src/modules/enquiries/queues.ts#enquiryStage
// (guard management-stage-split) — change both together.
import { isReadyToQuote } from "@/core-quote/queue";
import { openLoops } from "./queue";

export type ReviewStage = "lead" | "quote";

export const STAGE_LABEL: Record<ReviewStage, string> = {
  lead: "Lead Stage Review",
  quote: "Quote Stage Review",
};

export const STAGE_HINT: Record<ReviewStage, string> = {
  lead: "Still acquiring prices — spec fixes, rates awaited and decisions.",
  quote: "Every item priced — create, send, amend and close the quotation.",
};

type StageEnquiry = { items?: any[] | null; rateStatus?: string | null };

/** A SENT enquiry is in Quote — the quotation is prepared. Finance may have
 *  dropped the rate fields of an item that went out, so item pricing alone
 *  would claim a completed quotation was never priced. */
export function isSent(e: StageEnquiry | null | undefined): boolean {
  return String((e as any)?.rateStatus ?? "") === "sent";
}

/** Stage of an enquiry: a row with no items cannot be quoted. */
export function enquiryStage(e: StageEnquiry | null | undefined): ReviewStage {
  if (isSent(e)) return "quote";
  return isReadyToQuote(e as any) ? "quote" : "lead";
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