"use client";

// Inventory board — the horizontally split stock view. Plain columns separated
// by rules (no cards, no tinted slabs): category name, its roll-up and the
// items inside, left to right. Clicking a column focuses it so the KPI strip
// and the detail table follow.
import React from "react";
import type { HrInventoryCategory, HrInventoryItem } from "@/hr/types";
import { money, qty } from "@/hr/format";
import { stockTone } from "@/hr/inventory";

const DOT = [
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

function ItemRow({ item, onOpen }: { item: HrInventoryItem; onOpen: (item: HrInventoryItem) => void }) {
  const tone = stockTone(item);
  return (
    <li>
      <button onClick={() => onOpen(item)} className="group flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900">
        <span className={`h-1 w-1 shrink-0 rounded-full ${tone === "out" ? "bg-rose-500" : tone === "low" ? "bg-amber-500" : "bg-emerald-500/50"}`} />
        <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">{item.name}</span>
        <span className={`shrink-0 text-[11px] font-bold tabular-nums ${tone === "out" ? "text-rose-500" : tone === "low" ? "text-amber-600 dark:text-amber-400" : "text-[var(--text-secondary)]"}`}>
          {qty(item.currentQty, item.unit)}
        </span>
      </button>
    </li>
  );
}

/** One category column: roll-up line, health sliver and the items in it. */
export function CategoryColumn({ category, items, dot, focused, canManage, onFocus, onAdd, onOpen }: {
  category: HrInventoryCategory;
  items: HrInventoryItem[];
  dot: string;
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
  const shown = sorted.slice(0, 6);
  const ok = Math.max(0, category.itemCount - category.lowStockCount - category.outOfStockCount);
  const total = Math.max(1, ok + category.lowStockCount + category.outOfStockCount);
  return (
    <div className={`w-[256px] shrink-0 snap-start border-l border-[var(--border-card)] px-3 py-2 first:border-l-0 ${focused ? "bg-indigo-500/[0.04]" : ""}`}>
      <button onClick={onFocus} className="block w-full text-left">
        <div className="flex items-center gap-1.5">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
          <span className="min-w-0 flex-1 truncate text-xs font-bold text-[var(--text-primary)]">{category.name}</span>
          <span className="shrink-0 text-[10px] font-bold tabular-nums text-[var(--text-secondary)]">{category.itemCount}</span>
        </div>
        <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[10px] text-[var(--text-secondary)]">
          <span className="tabular-nums">{money(category.stockValue)}</span>
          <span className="flex items-center gap-1.5 font-semibold">
            {category.lowStockCount > 0 && <span className="text-amber-600 dark:text-amber-400">{category.lowStockCount} low</span>}
            {category.outOfStockCount > 0 && <span className="text-rose-500">{category.outOfStockCount} out</span>}
            {category.lowStockCount === 0 && category.outOfStockCount === 0 && <span>{category.movementCount} moves</span>}
          </span>
        </div>
        <div className="mt-1 flex h-[2px] overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
          <span className="bg-emerald-500" style={{ width: `${(ok / total) * 100}%` }} />
          <span className="bg-amber-500" style={{ width: `${(category.lowStockCount / total) * 100}%` }} />
          <span className="bg-rose-500" style={{ width: `${(category.outOfStockCount / total) * 100}%` }} />
        </div>
      </button>
      {shown.length > 0 ? (
        <ul className="mt-1.5 space-y-px">
          {shown.map((item) => <ItemRow key={item.id} item={item} onOpen={onOpen} />)}
        </ul>
      ) : (
        <p className="mt-1.5 px-1 text-[11px] text-[var(--text-secondary)]">No items yet.</p>
      )}
      <div className="mt-1 flex items-center justify-between px-1">
        {sorted.length > shown.length ? (
          <button onClick={onFocus} className="text-[10px] font-semibold text-indigo-500 hover:underline">+{sorted.length - shown.length} more</button>
        ) : <span />}
        {canManage && (
          <button onClick={onAdd} className="text-[10px] font-semibold text-[var(--text-secondary)] hover:text-indigo-500">+ Add</button>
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
  // Pinned boards first (the founder's chosen split), remaining populated
  // categories next so nothing with stock is hidden from the board.
  const shown = [...categories]
    .filter((c) => c.isBoard || c.itemCount > 0 || byCategory.has(c.id))
    .sort((a, b) => Number(b.isBoard) - Number(a.isBoard) || a.order - b.order);
  const loose: HrInventoryCategory[] = uncategorised.length > 0 ? [{
    id: "", name: "No category", order: 9999, active: true, isBoard: false,
    itemCount: uncategorised.length, lowStockCount: 0, outOfStockCount: 0,
    movementCount: 0, stockValue: 0,
  }] : [];
  const columns = [...shown, ...loose];
  if (columns.length === 0) return null;

  return (
    <div className="flex snap-x overflow-x-auto rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--bg-card)]">
      {columns.map((category, index) => (
        <CategoryColumn
          key={category.id || "none"}
          category={category}
          items={category.id ? byCategory.get(category.id) ?? [] : uncategorised}
          dot={DOT[index % DOT.length]}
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
