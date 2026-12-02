"use client";

// Inventory board — the horizontally split stock view. An "All stock" card
// opens the board (totals + the category distribution), then one panel per
// category with its value, a stock-health bar and the items that need eyes.
// Clicking a panel focuses it: the KPI strip and the detail table follow.
import React from "react";
import type { HrInventoryCategory, HrInventoryItem, InventoryMoveType } from "@/hr/types";
import { money, qty } from "@/hr/format";
import { inventorySummary, stockTone } from "@/hr/inventory";

const ACCENTS = [
  "bg-indigo-500", "bg-sky-500", "bg-emerald-500", "bg-amber-500",
  "bg-violet-500", "bg-rose-500", "bg-teal-500", "bg-orange-500",
];

const toneChip: Record<"out" | "low" | "ok", string> = {
  out: "border-rose-500/30 bg-rose-500/10 text-rose-500",
  low: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  ok: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
};

export function StockBadge({ item }: { item: HrInventoryItem }) {
  const tone = stockTone(item);
  if (tone === "ok") return null;
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${toneChip[tone]}`}>
      {tone === "out" ? "Out of stock" : "Low stock"}
    </span>
  );
}

/** Green → amber → red proportion of the category's stock health. */
function HealthBar({ ok, low, out }: { ok: number; low: number; out: number }) {
  const total = Math.max(1, ok + low + out);
  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
      {ok > 0 && <span className="bg-emerald-500" style={{ width: `${(ok / total) * 100}%` }} />}
      {low > 0 && <span className="bg-amber-500" style={{ width: `${(low / total) * 100}%` }} />}
      {out > 0 && <span className="bg-rose-500" style={{ width: `${(out / total) * 100}%` }} />}
    </div>
  );
}

function ItemRow({ item, onOpen }: { item: HrInventoryItem; onOpen: (item: HrInventoryItem) => void }) {
  const tone = stockTone(item);
  return (
    <li>
      <button onClick={() => onOpen(item)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${tone === "out" ? "bg-rose-500" : tone === "low" ? "bg-amber-500" : "bg-emerald-500/60"}`} />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text-primary)]">{item.name}</span>
        <span className={`shrink-0 text-xs font-extrabold tabular-nums ${tone === "out" ? "text-rose-500" : tone === "low" ? "text-amber-600 dark:text-amber-400" : ""}`}>
          {qty(item.currentQty, item.unit)}
        </span>
      </button>
    </li>
  );
}

/** One category column: header roll-up, stock health and the items in it. */
export function CategoryColumn({ category, items, accent, focused, canManage, onFocus, onAdd, onOpen }: {
  category: HrInventoryCategory;
  items: HrInventoryItem[];
  accent: string;
  focused: boolean;
  canManage: boolean;
  onFocus: () => void;
  onAdd: () => void;
  onOpen: (item: HrInventoryItem) => void;
}) {
  const sorted = [...items].sort((a, b) =>
    Number(b.outOfStock) - Number(a.outOfStock)
    || Number(b.lowStock) - Number(a.lowStock)
    || a.name.localeCompare(b.name));
  const shown = sorted.slice(0, 5);
  const ok = Math.max(0, category.itemCount - category.lowStockCount - category.outOfStockCount);
  return (
    <div className={`flex w-[284px] shrink-0 snap-start flex-col rounded-2xl border bg-[var(--bg-card)] transition-shadow ${focused ? "border-indigo-500/60 shadow-lg shadow-indigo-500/10" : "border-[var(--border-card)] hover:shadow-md"}`}>
      <button onClick={onFocus} className="px-3 pt-3 text-left">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 shrink-0 rounded-full ${accent}`} />
          <span className="min-w-0 flex-1 truncate text-sm font-bold text-[var(--text-primary)]">{category.name}</span>
          <span className="shrink-0 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">{category.itemCount}</span>
        </div>
        <div className="mt-1.5 flex items-baseline gap-1.5">
          <span className="text-lg font-extrabold tabular-nums text-[var(--text-primary)]">{money(category.stockValue)}</span>
          <span className="text-[10px] text-[var(--text-secondary)]">stock value</span>
        </div>
      </button>
      <div className="space-y-1 px-3 py-2">
        <HealthBar ok={ok} low={category.lowStockCount} out={category.outOfStockCount} />
        <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
          <span className="font-semibold tabular-nums">{category.movementCount} moves this month</span>
          {(category.lowStockCount > 0 || category.outOfStockCount > 0) && (
            <span className="flex items-center gap-1.5 font-bold">
              {category.lowStockCount > 0 && <span className="text-amber-600 dark:text-amber-400">{category.lowStockCount} low</span>}
              {category.outOfStockCount > 0 && <span className="text-rose-500">{category.outOfStockCount} out</span>}
            </span>
          )}
        </div>
      </div>
      <div className="min-h-[46px] flex-1 border-t border-[var(--border-card)]">
        {shown.length === 0 ? (
          <p className="px-3 py-4 text-center text-[11px] text-[var(--text-secondary)]">No items yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
            {shown.map((item) => <ItemRow key={item.id} item={item} onOpen={onOpen} />)}
          </ul>
        )}
        {sorted.length > shown.length && (
          <button onClick={onFocus} className="w-full px-3 py-1 text-[10px] font-semibold text-indigo-500 hover:bg-indigo-500/5">
            +{sorted.length - shown.length} more in {category.name}
          </button>
        )}
      </div>
      <button onClick={onFocus} className="border-t border-[var(--border-card)] px-3 py-1.5 text-left text-[10px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        {canManage ? "Open in table" : "View items"}
      </button>
      {canManage && (
        <button onClick={onAdd} className="border-t border-[var(--border-card)] px-3 py-1.5 text-[10px] font-bold text-indigo-500 hover:bg-indigo-500/5">
          + Add item to {category.name}
        </button>
      )}
    </div>
  );
}

export default function InventoryBoard({
  categories, items, focusedId, canManage, onFocus, onAddTo, onOpen,
}: {
  categories: readonly HrInventoryCategory[];
  items: readonly HrInventoryItem[];
  focusedId: string | null;
  canManage: boolean;
  onFocus: (id: string) => void;
  onAddTo: (categoryId: string) => void;
  onOpen: (item: HrInventoryItem) => void;
}) {
  const byCategory = new Map<string, HrInventoryItem[]>();
  const uncategorised: HrInventoryItem[] = [];
  for (const item of items) {
    if (!item.categoryId) { uncategorised.push(item); continue; }
    const list = byCategory.get(item.categoryId) ?? [];
    list.push(item);
    byCategory.set(item.categoryId, list);
  }
  // Pinned boards first (the founder's chosen split), remaining populated
  // categories next so nothing with stock is hidden from the board.
  const shown = [...categories]
    .filter((c) => c.isBoard || c.itemCount > 0 || byCategory.has(c.id))
    .sort((a, b) => Number(b.isBoard) - Number(a.isBoard) || a.order - b.order);
  const totals = inventorySummary(items as HrInventoryItem[]);
  const loose: HrInventoryCategory[] = uncategorised.length > 0 ? [{
    id: "", name: "No category", order: 9999, active: true, isBoard: false,
    itemCount: uncategorised.length, lowStockCount: 0, outOfStockCount: 0,
    movementCount: 0, stockValue: 0,
  }] : [];
  const columns = [...shown, ...loose];
  if (columns.length === 0) return null;

  const share = (n: number) => (totals.itemCount > 0 ? (n / totals.itemCount) * 100 : 0);
  return (
    <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:thin]">
      <button
        onClick={() => onFocus("")}
        className={`flex w-[248px] shrink-0 snap-start flex-col rounded-2xl border p-3 text-left text-white transition-shadow ${focusedId === null ? "border-indigo-400/60 shadow-lg shadow-indigo-500/20" : "border-transparent shadow-sm hover:shadow-md"} bg-gradient-to-br from-indigo-600 to-violet-700`}
      >
        <div className="text-[10px] font-extrabold uppercase tracking-wider text-white/70">All stock</div>
        <div className="mt-1 text-2xl font-extrabold tabular-nums">{totals.itemCount} items</div>
        <div className="text-[11px] text-white/80">{money(totals.stockValue)} at unit cost</div>
        <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-white/20">
          {columns.filter((c) => c.id).map((c, i) => (
            <span key={c.id} className={ACCENTS[i % ACCENTS.length]} style={{ width: `${share(c.itemCount)}%` }} />
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2 text-[10px] font-semibold text-white/85">
          <span>{totals.lowStockCount} low</span>
          <span className="opacity-50">·</span>
          <span>{totals.outOfStockCount} out</span>
          <span className="opacity-50">·</span>
          <span>{totals.movementCount} moves</span>
        </div>
        <div className="mt-auto pt-4 text-[10px] font-bold text-white/75">View every category →</div>
      </button>

      {columns.map((category, index) => (
        <CategoryColumn
          key={category.id || "none"}
          category={category}
          items={category.id ? byCategory.get(category.id) ?? [] : uncategorised}
          accent={ACCENTS[(index + 1) % ACCENTS.length]}
          focused={focusedId === (category.id || null)}
          canManage={canManage && !!category.id}
          onFocus={() => onFocus(category.id)}
          onAdd={() => onAddTo(category.id)}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}
