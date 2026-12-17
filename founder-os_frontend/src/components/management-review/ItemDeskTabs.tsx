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

/** Queue-row summary: total items, then one tidy row of PENDING desk counts
 *  (the compact row never prints item names — they live in the drawer).
 *  `Decided` is dropped here: the Decisions column already reports it. */
export function ItemDeskSummary({ buckets, focus, total, draftCount = 0 }: {
  buckets: ItemBuckets;
  focus: ItemBucket | null;
  total: number;
  draftCount?: number;
}) {
  const pending = bucketOrder(focus).filter((b) => b !== "closed" && buckets[b].length > 0);
  return (
    <span className="mt-1 flex flex-col gap-1">
      <span className="text-[11px] font-extrabold leading-none text-[var(--text-primary)]">
        {total} item{total === 1 ? "" : "s"}
      </span>
      {(pending.length > 0 || draftCount > 0) && (
        <span className="flex flex-wrap items-center gap-1">
          {pending.map((b) => (
            <span key={b} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold leading-none whitespace-nowrap ${CHIP[b]}`}>
              {SHORT[b]}
              <span className="tabular-nums opacity-80">{buckets[b].length}</span>
            </span>
          ))}
          {draftCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-extrabold leading-none whitespace-nowrap text-amber-700 dark:text-amber-300"
              title="Procurement's fix-spec request is a draft with Management — confirm it before Sales sees it">
              Fix spec requested
              <span className="tabular-nums opacity-80">{draftCount}</span>
            </span>
          )}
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
      {bucketOrder(preferred).map((b) => btn(b, ITEM_BUCKET_LABEL[b], buckets[b].length, `${buckets[b].length} item${buckets[b].length === 1 ? "" : "s"}`))}
      {btn("all", "All items", items.length, `${items.length} item${items.length === 1 ? "" : "s"}`)}
    </div>
  );
}
