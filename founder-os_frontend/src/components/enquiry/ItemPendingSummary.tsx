"use client";

// ItemPendingSummary — the compact itemwise "what is still owed" chip row used
// on both Management Review rows and Sales Lead Engine rows (moved out of the
// management-only ItemDeskTabs 2026-12-17 so both surfaces share one renderer).
// Pure display: buckets come from enquiry/item-desk.ts.
import type { ItemBucket, ItemBuckets } from "@/enquiry/item-desk";
import { bucketOrder } from "@/enquiry/item-desk";

const CHIP: Record<ItemBucket, string> = {
  sales: "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30",
  procurement: "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30",
  management: "text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 border-indigo-500/30",
  query: "text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/30",
  closed: "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
};
// Founder naming (2026-12-16): name the work — "Fix spec" (sales) and
// "Rates awaiting" (procurement) say what is owed, not merely which desk.
const SHORT: Record<ItemBucket, string> = { sales: "Fix spec", procurement: "Rates awaiting", management: "Management", query: "Queries", closed: "Decided" };

/** Queue-row summary: total items, then one tidy row of PENDING desk counts
 *  (the compact row never prints item names — they live in the drawer).
 *  `Decided` is dropped here: the Decisions column already reports it. */
export function ItemPendingSummary({ buckets, focus, total, draftCount = 0 }: {
  buckets: ItemBuckets;
  focus: ItemBucket | null;
  total: number;
  draftCount?: number;
}) {
  const pending = bucketOrder(focus).filter((b) => b !== "closed" && buckets[b].length > 0);
  return (
    <span className="mt-1 flex flex-col gap-1.5">
      <span className="text-xs font-extrabold leading-none text-[var(--text-primary)]">
        {total} item{total === 1 ? "" : "s"}
      </span>
      {(pending.length > 0 || draftCount > 0) && (
        <span className="flex flex-wrap items-center gap-1.5">
          {pending.map((b) => (
            <span key={b} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold leading-tight whitespace-nowrap ${CHIP[b]}`}>
              {SHORT[b]}
              <span className="tabular-nums opacity-80">{buckets[b].length}</span>
            </span>
          ))}
          {draftCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-extrabold leading-tight whitespace-nowrap text-amber-700 dark:text-amber-300"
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

export default ItemPendingSummary;