// enquiry/lead-filter.ts — horizontal lenses over the Sales Lead Engine
// Lead Stage list (founder ask 2026-12-17). Pure + sync.
//
// Mirror of the Management Review filter row (`review-filter.ts`): a row can
// match more than one lens, "All" is the default and lists every Lead Stage
// row. The Rates Ready lens uses the SAME gate as the "Create quotation" button
// (`canCreateQuote`), plus the complete-revision gate for a quoted enquiry that
// is back in Lead Stage for revision (Sales can then return it to Quote Stage).
import type { Enquiry } from "@/types";
import { isVisibleSpecFlag } from "./queue";
import { revisionUndecidedItems } from "./revise";
import { canCreateQuote } from "@/core-quote/queue";

export type LeadFilter = "all" | "fixspec" | "ratesready" | "queries";

export const LEAD_FILTERS: readonly { key: LeadFilter; label: string; hint: string }[] = [
  { key: "all", label: "All", hint: "Every enquiry in Lead Stage" },
  { key: "fixspec", label: "Fix Spec", hint: "Items Sales must fix before they can be priced" },
  { key: "ratesready", label: "Rates Ready", hint: "Every line priced — ready to quote, or return to Quote Stage" },
  { key: "queries", label: "Queries", hint: "Open queries still waiting to be resolved" },
];

/** Any item with a VISIBLE sales spec ask (bypassed items excluded — a
 *  stranded loop on a rate-available/not-available line is not Fix Spec). */
export function hasFixSpec(e: Pick<Enquiry, "items">): boolean {
  return (e.items ?? []).some((it) => isVisibleSpecFlag(it));
}

/** Number of items waiting on a Sales spec fix (the red tab count). */
export function fixSpecItemCount(e: Pick<Enquiry, "items">): number {
  return (e.items ?? []).filter((it) => isVisibleSpecFlag(it)).length;
}

/** Ready to turn into a quotation right now — the exact Create-quotation gate —
 *  or a quoted enquiry back in Lead Stage whose revision lines are all decided
 *  (ready to return to Quote Stage). */
export function isRatesReady(
  e: Pick<Enquiry, "items"> & { rateStatus?: string | null; quoteNo?: string | null; quoteStatus?: string | null; sentRevisionAt?: string | null },
): boolean {
  if (canCreateQuote(e as any)) return true;
  if (!String((e as any)?.sentRevisionAt ?? "").trim()) return false;
  const items = e.items ?? [];
  return items.length > 0 && revisionUndecidedItems(items).length === 0;
}

/** Does the row carry at least one open query (asks + answered-not-resolved)? */
export function hasOpenQueryRow(e: Pick<Enquiry, "id">, openByEnquiry: ReadonlyMap<string, number>): boolean {
  return (openByEnquiry.get(e.id) ?? 0) > 0;
}

export function rowMatchesLeadFilter(e: Enquiry, filter: LeadFilter, openByEnquiry: ReadonlyMap<string, number>): boolean {
  if (filter === "fixspec") return hasFixSpec(e);
  if (filter === "ratesready") return isRatesReady(e);
  if (filter === "queries") return hasOpenQueryRow(e, openByEnquiry);
  return true;
}

export function filterLeadRows(rows: Enquiry[], filter: LeadFilter, openByEnquiry: ReadonlyMap<string, number>): Enquiry[] {
  if (filter === "all") return rows;
  return rows.filter((e) => rowMatchesLeadFilter(e, filter, openByEnquiry));
}

export interface LeadFilterCounts {
  /** Enquiries in All. */
  all: number;
  /** ITEMS waiting on a sales spec fix (the red badge). */
  fixspec: number;
  /** Enquiries ready to quote. */
  ratesready: number;
  /** OPEN queries across the rows (asks + answered-not-resolved). */
  queries: number;
}

/** Tab badges. Fix Spec and Queries count the pending THINGS (items / open
 *  queries); All and Rates Ready count enquiries. */
export function leadFilterCounts(rows: Enquiry[], openByEnquiry: ReadonlyMap<string, number>): LeadFilterCounts {
  const out: LeadFilterCounts = { all: rows.length, fixspec: 0, ratesready: 0, queries: 0 };
  for (const e of rows) {
    out.fixspec += fixSpecItemCount(e);
    if (isRatesReady(e)) out.ratesready += 1;
    out.queries += openByEnquiry.get(e.id) ?? 0;
  }
  return out;
}