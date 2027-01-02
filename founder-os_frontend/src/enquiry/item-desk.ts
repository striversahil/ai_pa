// enquiry/item-desk.ts — ONE exclusive current stage for every item in the
// Management Review panel. Pure + sync.
//
// Founder rule (2027-01-02): an item appears under exactly ONE stage filter.
// Priority when more than one condition is true:
//   1. Open Queries (any unresolved thread / query loop)
//   2. Fix Spec (open spec ask, including procurement drafts awaiting Management)
//   3. Rates Awaiting (spec clear, procurement still owes rates)
//   4. Management Rates Awaiting (vendor rates / internal rates / availability decision)
//   5. Active Review (Quote Stage quotation still in review, nothing else pending)
//   6. Completed / Closed
//
// The SAME buckets drive tab counts, row status chips, the drawer and the
// item split — never a second definition of "pending" per view.
import type { Enquiry, EnquiryItem } from "@/types";
import { itemNeedsDecision, itemNeedsRates, isOpenSpecFlag } from "./queue";
import { allLoops, openLoops } from "./loops";
import { isQuoteUnderReview } from "./stage";

export type ItemDesk = "sales" | "procurement" | "management";
export type ItemBucket = ItemDesk | "query" | "review" | "closed";
export const ITEM_DESKS: readonly ItemDesk[] = ["sales", "procurement", "management"];

export const ITEM_BUCKET_LABEL: Record<ItemBucket, string> = {
  query: "Open Queries",
  sales: "Fix Spec",
  procurement: "Rates Awaiting",
  management: "Management Rates Awaiting",
  review: "Active Review",
  closed: "Completed / Closed",
};

/** Display priority: highest outstanding stage first. */
export const ITEM_BUCKET_ORDER: readonly ItemBucket[] = [
  "query", "sales", "procurement", "management", "review", "closed",
];

/** The slice of an open thread this needs (any desk's inbox row fits). */
export interface ItemThreadShape {
  enquiryId: string;
  itemIndex: number;
  status: string;
  waitingOn?: string;
  waitingOnAll?: string[];
}

function hasOpenThread(threads: readonly ItemThreadShape[], enquiryId: string, itemIndex: number): boolean {
  return threads.some((t) => t.enquiryId === enquiryId && t.itemIndex === itemIndex && t.status === "open");
}

/** The one current stage of one item. First match wins. */
export function itemStage(
  it: EnquiryItem,
  options: { openQueryThread?: boolean; quoteUnderReview?: boolean } = {},
): ItemBucket {
  // 1. An open query owns the item until it is formally resolved.
  if (options.openQueryThread || openLoops(it, "query").length > 0) return "query";

  const bypassed = !!it?.rateAvailable || !!(it as any)?.notAvailable;
  // A bypassed line owes no spec/rate/decision work. It only remains under an
  // active Quote Stage quotation for review; otherwise it is completed.
  if (bypassed) return options.quoteUnderReview ? "review" : "closed";

  // 2. Spec is not fixed yet — both procurement drafts awaiting Management
  // confirmation and asks transmitted to Sales stay here, never Rates Awaiting.
  if (isOpenSpecFlag(it)) return "sales";

  // 3. Spec is clear; procurement still has to source / revise a rate.
  if (itemNeedsRates(it)) return "procurement";

  // 4. Vendor rates are in (or management sources internally) and Management
  // must finalize pricing / approve a not-available decision.
  const notAvailableAsk = !it?.internalRates && openLoops(it, "not_available").length > 0;
  if (itemNeedsDecision(it) || notAvailableAsk) return "management";

  // 5. A live Quote Stage quotation with no higher-priority work.
  if (options.quoteUnderReview) return "review";

  // 6. Everything required is done.
  return "closed";
}

export type ItemBuckets = Record<ItemBucket, number[]>;

/** Exclusive item split for one enquiry: every item index appears once. */
export function itemBuckets(
  e: Pick<Enquiry, "id" | "items"> & Partial<Pick<Enquiry, "rateStatus" | "quoteStatus" | "quoteId" | "quoteNo" | "sentRevisionAt">>,
  threads: readonly ItemThreadShape[] = [],
  _viewDesk?: ItemDesk,
): ItemBuckets {
  const out: ItemBuckets = { query: [], sales: [], procurement: [], management: [], review: [], closed: [] };
  const quoteUnderReview = isQuoteUnderReview(e as any);
  (e.items ?? []).forEach((it, i) => {
    const stage = itemStage(it, {
      openQueryThread: hasOpenThread(threads, e.id, i),
      quoteUnderReview,
    });
    out[stage].push(i);
  });
  return out;
}

/** The bucket an enquiry opens on: the view's own bucket when it has items,
 *  else Open Queries first, then the display priority. */
export function defaultBucket(b: ItemBuckets, preferred: ItemBucket | null): ItemBucket {
  if (preferred && b[preferred].length > 0) return preferred;
  if (b.query.length > 0) return "query";
  return ITEM_BUCKET_ORDER.find((bucket) => b[bucket].length > 0) ?? "closed";
}

/** Bucket order for the drawer button row: the opened bucket first. */
export function bucketOrder(preferred: ItemBucket | null): ItemBucket[] {
  return preferred ? [preferred, ...ITEM_BUCKET_ORDER.filter((b) => b !== preferred)] : [...ITEM_BUCKET_ORDER];
}

/** Latest answer SALES gave to a spec/size ask on this item (shown next to
 *  the markup inputs so management decides with the clarification in view). */
export function latestSalesClarification(it: EnquiryItem): { text: string; at: string; asked: string } | null {
  const answered = allLoops(it)
    .filter((l) => l.kind === "spec" && l.status === "answered" && l.answer?.by === "sales" && l.answer.text.trim())
    .sort((a, b) => String(b.answer?.at ?? "").localeCompare(String(a.answer?.at ?? "")));
  const l = answered[0];
  return l?.answer ? { text: l.answer.text, at: l.answer.at, asked: l.text } : null;
}
