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
import { itemNeedsDecision, itemNeedsRates, isOpenSpecFlag } from "./queue";
import { allLoops, openLoops } from "./loops";

export type ItemDesk = "sales" | "procurement" | "management";
export type ItemBucket = ItemDesk | "closed";
export const ITEM_DESKS: readonly ItemDesk[] = ["sales", "procurement", "management"];

// Founder naming (2026-12-16): name the WORK, not the desk — "Pending from
// Sales" never said what sales had to do, and "Pending from Procurement"
// misread as "they owe a rate" when the row could be them ASKING sales.
export const ITEM_BUCKET_LABEL: Record<ItemBucket, string> = {
  sales: "Fix spec",
  procurement: "Rates awaiting",
  management: "Pending from Management",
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

function threadWaits(threads: readonly ItemThreadShape[], enquiryId: string, i: number): Set<string> {
  const out = new Set<string>();
  for (const t of threads) {
    if (t.status !== "open" || t.enquiryId !== enquiryId || t.itemIndex !== i) continue;
    for (const d of t.waitingOnAll?.length ? t.waitingOnAll : [t.waitingOn]) out.add(d);
  }
  return out;
}

/** Desks that owe the next move on one item (empty = nothing pending). */
export function itemDesks(it: EnquiryItem, waits: Set<string> = new Set()): Set<ItemDesk> {
  const out = new Set<ItemDesk>();
  const bypassed = !!it?.rateAvailable || !!(it as any)?.notAvailable;
  const notAvailAsk = openLoops(it, "not_available").length > 0;
  if (!bypassed) {
    if (isOpenSpecFlag(it) || openLoops(it, undefined, "sales").length > 0) out.add("sales");
    if ((itemNeedsRates(it) && !isOpenSpecFlag(it)) || openLoops(it, undefined, "procurement").length > 0) out.add("procurement");
    if (itemNeedsDecision(it) || openLoops(it, undefined, "management").length > 0) out.add("management");
  }
  if (notAvailAsk) out.add("management");
  for (const d of ITEM_DESKS) if (waits.has(d)) out.add(d);
  return out;
}

export type ItemBuckets = Record<ItemBucket, number[]>;

/** Item indices per bucket for one enquiry. */
export function itemBuckets(e: Pick<Enquiry, "id" | "items">, threads: readonly ItemThreadShape[] = []): ItemBuckets {
  const out: ItemBuckets = { sales: [], procurement: [], management: [], closed: [] };
  (e.items ?? []).forEach((it, i) => {
    const desks = itemDesks(it, threadWaits(threads, e.id, i));
    if (desks.size === 0) out.closed.push(i);
    for (const d of desks) out[d].push(i);
  });
  return out;
}

/** The bucket a queue view opens on: the view's own desk when it has items,
 *  else the first non-empty desk, else closed. */
export function defaultBucket(b: ItemBuckets, preferred: ItemBucket | null): ItemBucket {
  if (preferred && b[preferred].length > 0) return preferred;
  return ITEM_DESKS.find((d) => b[d].length > 0) ?? "closed";
}

/** Bucket order for the button row: the view's desk first, the rest stable. */
export function bucketOrder(preferred: ItemBucket | null): ItemBucket[] {
  const all: ItemBucket[] = [...ITEM_DESKS, "closed"];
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
