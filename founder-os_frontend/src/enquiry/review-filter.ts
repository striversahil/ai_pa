// enquiry/review-filter.ts — exclusive stage filters above each Management
// Review stage. One item belongs to one bucket (item-desk.ts#itemStage);
// a row is listed under a filter only when it has items in that bucket.
import type { Enquiry } from "@/types";
import { ITEM_BUCKET_LABEL, itemBuckets, type ItemBucket, type ItemBuckets, type ItemThreadShape } from "./item-desk";

export type ReviewFilter = Exclude<ItemBucket, "closed">;

export const REVIEW_FILTERS: readonly { key: ReviewFilter; label: string; bucket: ItemBucket; hint: string }[] = [
  { key: "query", label: ITEM_BUCKET_LABEL.query, bucket: "query", hint: "Items with an unresolved query — no other stage applies" },
  { key: "sales", label: ITEM_BUCKET_LABEL.sales, bucket: "sales", hint: "Items whose specification is not fixed yet" },
  { key: "procurement", label: ITEM_BUCKET_LABEL.procurement, bucket: "procurement", hint: "Spec clear; procurement still has to source rates" },
  { key: "management", label: ITEM_BUCKET_LABEL.management, bucket: "management", hint: "Rates / availability decisions waiting on Management" },
  { key: "review", label: ITEM_BUCKET_LABEL.review, bucket: "review", hint: "Quote Stage items under active quotation review" },
];

/** Quote Stage adds Active Review; Lead Stage has no quotation to review yet. */
export function reviewFiltersFor(stage: "lead" | "quote") {
  return stage === "quote" ? REVIEW_FILTERS : REVIEW_FILTERS.filter((f) => f.key !== "review");
}

/** Drawer bucket to open on for a filter. */
export function filterBucket(filter: ReviewFilter): ItemBucket {
  return REVIEW_FILTERS.find((f) => f.key === filter)?.bucket ?? filter;
}

/** Does one enquiry's exclusive item split match the filter? */
export function rowMatchesFilter(b: ItemBuckets, filter: ReviewFilter): boolean {
  return b[filter].length > 0;
}

/** Per-filter enquiry counts for the tab row (exactly the rows listed). */
export function reviewFilterCounts(rows: Enquiry[], threads: readonly ItemThreadShape[] = []): Record<ReviewFilter, number> {
  const out: Record<ReviewFilter, number> = { query: 0, sales: 0, procurement: 0, management: 0, review: 0 };
  for (const e of rows) {
    const b = itemBuckets(e, threads);
    for (const f of REVIEW_FILTERS) if (rowMatchesFilter(b, f.key)) out[f.key] += 1;
  }
  return out;
}

/** Apply one exclusive stage filter over an already stage-scoped row list. */
export function filterReviewRows(rows: Enquiry[], filter: ReviewFilter, threads: readonly ItemThreadShape[] = []): Enquiry[] {
  return rows.filter((e) => rowMatchesFilter(itemBuckets(e, threads), filter));
}
