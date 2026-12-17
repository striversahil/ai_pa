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
  closed: "bg-emerald-600 text-white",
};

const CHIP: Record<ItemBucket, string> = {
  sales: "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30",
  procurement: "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30",
  management: "text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 border-indigo-500/30",
  query: "text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/30",
  closed: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
};
// Founder naming (2026-12-16): name the work — "Fix spec" (sales) and
// "Rates awaiting" (procurement) say what is owed, not merely which desk holds it.
const SHORT: Record<ItemBucket, string> = { sales: "Fix spec", procurement: "Rates awaiting", management: "Management", query: "Queries", closed: "Decided" };

/** Queue-row summary: item count per desk, and the item names the CURRENT
 *  view owes (so "Pending from Sales" says WHICH items sales must fix). */
export function ItemDeskSummary({ buckets, items, focus }: { buckets: ItemBuckets; items: EnquiryItem[]; focus: ItemBucket | null }) {
  const focusNames = focus ? buckets[focus].map((i) => items[i]?.name || `Item ${i + 1}`) : [];
  return (
    <span className="mt-1 block">
      <span className="flex flex-wrap gap-1">
        {bucketOrder(focus).filter((b) => buckets[b].length > 0).map((b) => (
          <span key={b} className={`px-1.5 py-0.5 rounded-full border text-[10px] font-extrabold whitespace-nowrap ${CHIP[b]}`}>
            {SHORT[b]} {buckets[b].length}
          </span>
        ))}
      </span>
      {focusNames.length > 0 && (
        <span className="mt-0.5 block text-[11px] font-semibold text-[var(--text-primary)] max-w-[24rem] line-clamp-2" title={focusNames.join(", ")}>
          {SHORT[focus!]}: {focusNames.slice(0, 4).join(" · ")}{focusNames.length > 4 ? ` +${focusNames.length - 4} more` : ""}
        </span>
      )}
    </span>
  );
}

export default function ItemDeskTabs({ buckets, items, active, preferred, onPick }: {
  buckets: ItemBuckets;
  items: EnquiryItem[];
  active: ItemBucket | "all";
  preferred: ItemBucket | null;
  onPick: (b: ItemBucket | "all") => void;
}) {
  const names = (b: ItemBucket) => buckets[b].map((i) => items[i]?.name || `Item ${i + 1}`).join(", ");
  const btn = (key: ItemBucket | "all", label: string, count: number, title: string) => {
    const on = active === key;
    return (
      <button key={key} type="button" role="tab" aria-selected={on} title={title}
        onClick={() => onPick(key)}
        className={`flex items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-[11px] font-extrabold cursor-pointer border-0 transition-colors ${
          on ? `${key === "all" ? "bg-zinc-700 text-white" : TONE[key]} shadow`
            : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
        }`}>
        {label}
        <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${on ? "bg-white/20" : "bg-[var(--bg-input)]"}`}>{count}</span>
      </button>
    );
  };
  return (
    <div role="tablist" aria-label="Items by desk"
      className="flex gap-1 overflow-x-auto rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-1.5">
      {bucketOrder(preferred).map((b) => btn(b, ITEM_BUCKET_LABEL[b], buckets[b].length, names(b) || "No items"))}
      {btn("all", "All items", items.length, "Every item on this enquiry")}
    </div>
  );
}
