"use client";

// Inventory board — the horizontally split stock view. One panel per
// category, laid out left to right so HR reads the bifurcation at a glance;
// clicking a panel focuses it (the KPI strip and the detail table follow).
import React from "react";
import type { HrInventoryCategory, HrInventoryItem, InventoryMoveType } from "@/hr/types";
import { money, qty } from "@/hr/format";
import { stockTone } from "@/hr/inventory";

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

/** One category column: header roll-up + the items that live in it. */
export function CategoryColumn({ category, items, focused, canManage, onFocus, onAdd, onOpen }: {
  category: HrInventoryCategory;
  items: HrInventoryItem[];
  focused: boolean;
  canManage: boolean;
  onFocus: () => void;
  onAdd: () => void;
  onOpen: (item: HrInventoryItem, mode?: InventoryMoveType) => void;
}) {
  return (
    <div
      className={`flex w-[280px] shrink-0 flex-col rounded-2xl border bg-white dark:bg-zinc-950 ${focused ? "border-indigo-500/60 shadow-[0_0_0_1px_rgba(99,102,241,0.25)]" : "border-zinc-200 dark:border-zinc-800"}`}
    >
      <div className="flex items-start justify-between gap-2 border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
        <button onClick={onFocus} className="min-w-0 flex-1 text-left">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-extrabold text-zinc-900 dark:text-zinc-100">{category.name}</span>
            {!category.active && <span className="rounded bg-zinc-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-zinc-500">Archived</span>}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-zinc-500">
            <span className="tabular-nums">{category.itemCount} {category.itemCount === 1 ? "item" : "items"}</span>
            <span className="tabular-nums">{money(category.stockValue)}</span>
            {category.lowStockCount > 0 && <span className="font-bold text-amber-600 dark:text-amber-400">{category.lowStockCount} low</span>}
            {category.outOfStockCount > 0 && <span className="font-bold text-rose-500">{category.outOfStockCount} out</span>}
          </div>
        </button>
        {canManage && (
          <button onClick={onAdd} title={`Add an item to ${category.name}`}
            className="shrink-0 rounded-lg px-1.5 py-0.5 text-xs font-bold text-indigo-500 hover:bg-indigo-500/10">+</button>
        )}
      </div>
      <div className="max-h-[320px] min-h-[64px] flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-[11px] text-zinc-400">No items yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {items.map((item) => (
              <li key={item.id}>
                <button onClick={() => onOpen(item)} className="block w-full px-3 py-1.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">{item.name}</span>
                    <span className={`shrink-0 text-xs font-extrabold tabular-nums ${stockTone(item) === "out" ? "text-rose-500" : stockTone(item) === "low" ? "text-amber-600 dark:text-amber-400" : "text-zinc-800 dark:text-zinc-100"}`}>
                      {item.currentQty.toLocaleString("en-IN", { maximumFractionDigits: 3 })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500">
                    <span className="truncate">{item.unit} · reorder {qty(item.reorderLevel, item.unit)}</span>
                    {item.stockValue != null && <span className="tabular-nums">{money(item.stockValue)}</span>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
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
  // Pinned boards first (the founder's chosen split), then the rest by order.
  const shown = [...categories].sort((a, b) => Number(b.isBoard) - Number(a.isBoard) || a.order - b.order);
  const loose: HrInventoryCategory[] = uncategorised.length > 0
    ? [{ id: "", name: "No category", order: 9999, active: true, isBoard: false, itemCount: uncategorised.length, lowStockCount: 0, outOfStockCount: 0, movementCount: 0, stockValue: 0 }]
    : [];
  const columns = [...shown, ...loose];
  if (columns.length === 0) return null;
  return (
    <div className="scrollbar-thin flex gap-2 overflow-x-auto pb-2">
      {columns.map((category) => (
        <CategoryColumn
          key={category.id || "none"}
          category={category}
          items={category.id ? byCategory.get(category.id) ?? [] : uncategorised}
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
