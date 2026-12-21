// enquiry/item-desk.ts — which desk owes the next move on each ITEM of an
// enquiry (founder ask 2026-12-07: inside one enquiry, split the items into
// Fix spec / Rates awaiting / Pending from Management).
//
// Pure + sync. Built ONLY from the queue predicates in ./queue and ./loops
// (the same ones the desk queues use), plus the open query threads the desk
// was served — never a second definition of "pending". An item may owe two
// desks at once (a flagged spec that already carries quotes waits on sales
// AND on the management decision); the buckets are lenses, like the tabs.
import type { Enquiry, EnquiryItem } from "@/types";
import { itemNeedsDecision, itemNeedsRates, isOpenSpecFlag, isSpecDraftPendingManagement, isSpecForwardedToSales } from "./queue";
import { allLoops, openLoops } from "./loops";

export type ItemDesk = "sales" | "procurement" | "management";
/** "query" is a lens, not a desk (founder ask 2026-12-17): items with an
 *  UNRESOLVED query, shown in the same split so management reads the
 *  question under its item. An item can be in "query" and a desk bucket. */
export type ItemBucket = ItemDesk | "query" | "closed";
export const ITEM_DESKS: readonly ItemDesk[] = ["sales", "procurement", "management"];

// Founder naming (2026-12-16): name the WORK, not the desk — "Pending from
// Sales" never said what sales had to do, and "Pending from Procurement"
// misread as "they owe a rate" when the row could be them ASKING sales.
export const ITEM_BUCKET_LABEL: Record<ItemBucket, string> = {
  sales: "Fix spec",
  procurement: "Rates awaiting",
  management: "Pending from Management",
  query: "Open queries",
  closed: "Decided / closed",
};

/** The slice of an open thread this needs (any desk's inbox row fits). */
export interface ItemThreadShape {
  enquiryId: string;
  itemIndex: number;
  status: string;
  waitingOn: string;
  waitingOnAll?: string[];
}

function threadWaits(threads: readonly ItemThreadShape[], enquiryId: string, i: number, viewDesk?: ItemDesk): Set<string> {
  const out = new Set<string>();
  for (const t of threads) {
    if (t.status !== "open" || t.enquiryId !== enquiryId || t.itemIndex !== i) continue;
    const waited = t.waitingOnAll?.length ? t.waitingOnAll : [t.waitingOn];
    // The Management Review panel is an action list, not a conversation
    // archive: a query Management has already answered waits on another desk
    // and must not keep the enquiry in Management's pending split.
    if (viewDesk && !waited.includes(viewDesk)) continue;
    for (const d of waited) out.add(d);
  }
  return out;
}

/** Desks that owe the next move on one item (empty = nothing pending).
 *  `viewDesk` narrows query-driven work to the viewing desk: Management sees
 *  only queries still waiting on Management, never ones it already answered. */
export function itemDesks(it: EnquiryItem, waits: Set<string> = new Set(), viewDesk?: ItemDesk): Set<ItemDesk> {
  const out = new Set<ItemDesk>();
  const bypassed = !!it?.rateAvailable || !!(it as any)?.notAvailable;
  // A bypassed item runs no quoting loop (mirror: backend queues.ts
  // isBypassedItem) — a stranded open not-available ask must not keep it on
  // Management's desk (Enquiry No 4 - 19 DEC TL).
  const notAvailAsk = !(bypassed || !!(it as any)?.internalRates) && openLoops(it, "not_available").length > 0;
  if (!bypassed) {
    if (viewDesk === "management") {
      // Fix spec: only after Management transmitted the draft to Sales.
      if (isSpecForwardedToSales(it)) out.add("sales");
      // A procurement spec draft sits with Management under Rates awaiting
      // until confirmed/edited (founder ask 2026-12-17).
      if (isSpecDraftPendingManagement(it) || itemNeedsRates(it)) out.add("procurement");
      if (itemNeedsDecision(it) || notAvailAsk || openLoops(it, "query", "management").length > 0) out.add("management");
    } else {
      if (isOpenSpecFlag(it) || openLoops(it, undefined, "sales").length > 0) out.add("sales");
      if ((itemNeedsRates(it) && !isOpenSpecFlag(it)) || openLoops(it, undefined, "procurement").length > 0) out.add("procurement");
      if (itemNeedsDecision(it) || notAvailAsk || openLoops(it, undefined, "management").some((l) => l.kind !== "not_available")) out.add("management");
    }
  }
  if (notAvailAsk) out.add("management");
  for (const d of ITEM_DESKS) if (waits.has(d)) out.add(d);
  return out;
}

export type ItemBuckets = Record<ItemBucket, number[]>;

/** Item indices per bucket for one enquiry. `viewDesk` narrows query work to
 *  the desk reading the split (Management Review passes "management"). */
export function itemBuckets(e: Pick<Enquiry, "id" | "items">, threads: readonly ItemThreadShape[] = [], viewDesk?: ItemDesk): ItemBuckets {
  const out: ItemBuckets = { sales: [], procurement: [], management: [], query: [], closed: [] };
  (e.items ?? []).forEach((it, i) => {
    const waits = threadWaits(threads, e.id, i, viewDesk);
    const desks = itemDesks(it, waits, viewDesk);
    if (desks.size === 0) out.closed.push(i);
    for (const d of desks) out[d].push(i);
    const waitsOnView = viewDesk ? waits.has(viewDesk) : waits.size > 0;
    const openQueryLoops = viewDesk ? openLoops(it, "query", viewDesk) : openLoops(it, "query");
    if (waitsOnView || openQueryLoops.length > 0) out.query.push(i);
  });
  return out;
}

/** The bucket an enquiry opens on: the view's own desk when it has items,
 *  else unresolved queries (founder ask 2026-12-17), else the first
 *  non-empty desk, else closed. */
export function defaultBucket(b: ItemBuckets, preferred: ItemBucket | null): ItemBucket {
  if (preferred && b[preferred].length > 0) return preferred;
  if (b.query.length > 0) return "query";
  return ITEM_DESKS.find((d) => b[d].length > 0) ?? "closed";
}

/** Bucket order for the button row: the view's desk first, then open
 *  queries, the rest stable. */
export function bucketOrder(preferred: ItemBucket | null): ItemBucket[] {
  const all: ItemBucket[] = ["query", ...ITEM_DESKS, "closed"];
  return preferred ? [preferred, ...all.filter((b) => b !== preferred)] : all;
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
