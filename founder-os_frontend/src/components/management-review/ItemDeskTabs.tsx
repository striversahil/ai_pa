"use client";

// Horizontal item split inside ONE enquiry: Fix spec / Rates awaiting /
// Management / Decided. The queue view the enquiry was opened from comes
// first and is selected by default (founder ask 2026-12-07). Pure display —
// buckets come from enquiry/item-desk.ts.
import type { EnquiryItem } from "@/types";
import { ITEM_BUCKET_LABEL, bucketOrder, type ItemBucket, type ItemBuckets } from "@/enquiry/item-desk";

const TONE: Record<ItemBucket, string> = {
  sales: "bg-amber-500 text-white",
  procurement: "bg-sky-600 text-white",
  management: "bg-[var(--color-brand-indigo)] text-white",
  query: "bg-violet-600 text-white",
  review: "bg-cyan-600 text-white",
  closed: "bg-emerald-600 text-white",
};

// The itemwise "pending" chip row moved to components/enquiry/ItemPendingSummary
// (2026-12-17) so the Sales Lead Engine rows render the same summary. Kept as a
// re-export so existing Management Review imports keep working.
export { ItemPendingSummary as ItemDeskSummary } from "@/components/enquiry/ItemPendingSummary";

export default function ItemDeskTabs({ buckets, items, active, preferred, onPick }: {
  buckets: ItemBuckets;
  items: EnquiryItem[];
  active: ItemBucket | "all";
  preferred: ItemBucket | null;
  onPick: (b: ItemBucket | "all") => void;
}) {
  const btn = (key: ItemBucket | "all", label: string, count: number, title: string) => {
    const on = active === key;
    return (
      <button key={key} type="button" role="tab" aria-selected={on} title={title}
        onClick={() => onPick(key)}
        className={`flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-extrabold cursor-pointer border-0 transition-colors md:min-h-0 ${
          on ? `${key === "all" ? "bg-zinc-700 text-white" : TONE[key]} shadow`
            : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
        }`}>
        {label}
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${on ? "bg-white/20" : "bg-[var(--bg-input)]"}`}>{count}</span>
      </button>
    );
  };
  return (
    <div role="tablist" aria-label="Items by desk"
      className="flex gap-1 overflow-x-auto rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-1.5">
      {bucketOrder(preferred).map((b) => btn(b, ITEM_BUCKET_LABEL[b], buckets[b].length, `${buckets[b].length} item${buckets[b].length === 1 ? "" : "s"}`))}
      {btn("all", "All items", items.length, `${items.length} item${items.length === 1 ? "" : "s"}`)}
    </div>
  );
}
