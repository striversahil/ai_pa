// enquiry/review-filter.ts — the horizontal filters above each Management
// Review stage (founder ask 2026-12-17). They are LENSES: a row can match more
// than one filter, and the stage split itself never changes. Pure + sync.
import type { Enquiry } from "@/types";
import { itemBuckets, type ItemBucket, type ItemBuckets, type ItemThreadShape } from "./item-desk";

export type ReviewFilter = "all" | "management" | "query" | "sales" | "procurement";

export const REVIEW_FILTERS: readonly { key: ReviewFilter; label: string; bucket: ItemBucket | "all"; hint: string }[] = [
  { key: "all", label: "All", bucket: "all", hint: "Every pending enquiry in this stage" },
  { key: "management", label: "Pending from Management", bucket: "management", hint: "Items waiting on a management decision" },
  { key: "query", label: "Open Queries", bucket: "query", hint: "Queries still waiting on Management" },
  { key: "sales", label: "Fix spec", bucket: "sales", hint: "Spec requests transmitted to Sales" },
  { key: "procurement", label: "Rates awaiting", bucket: "procurement", hint: "Rates / procurement requests not yet in" },
];

/** Drawer bucket to open on for a filter. "all" shows every item. */
export function filterBucket(filter: ReviewFilter): ItemBucket | "all" {
  return REVIEW_FILTERS.find((f) => f.key === filter)?.bucket ?? "all";
}

/** Does one enquiry's item split match the filter? */
export function rowMatchesFilter(b: ItemBuckets, filter: ReviewFilter): boolean {
  if (filter === "all") {
    return b.management.length > 0 || b.procurement.length > 0 || b.sales.length > 0 || b.query.length > 0;
  }
  return b[filter].length > 0;
}

/** Per-filter enquiry counts for the tab row (stage rows are already scoped). */
export function reviewFilterCounts(rows: Enquiry[], threads: readonly ItemThreadShape[] = []): Record<ReviewFilter, number> {
  const out: Record<ReviewFilter, number> = { all: 0, management: 0, query: 0, sales: 0, procurement: 0 };
  for (const e of rows) {
    const b = itemBuckets(e, threads, "management");
    for (const f of REVIEW_FILTERS) if (rowMatchesFilter(b, f.key)) out[f.key] += 1;
  }
  return out;
}

/** Apply one filter lens over an already stage-scoped row list. */
export function filterReviewRows(rows: Enquiry[], filter: ReviewFilter, threads: readonly ItemThreadShape[] = []): Enquiry[] {
  if (filter === "all") return rows;
  return rows.filter((e) => rowMatchesFilter(itemBuckets(e, threads, "management"), filter));
}