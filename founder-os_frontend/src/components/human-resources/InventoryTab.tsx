"use client";

// Inventory — one horizontal tab strip of categories on top, and a dense table
// of whatever tab is selected below. The tab strip IS the bifurcation: its
// order is the founder's board pin order, every tab carries its own count and
// the strip scrolls when there are more categories than fit. The summary line
// under the tabs (and the table toolbar) restart from the single mirrored
// inventorySummary(), so the numbers always describe the rows on screen.
import React, { useMemo, useRef, useState } from "react";
import ConfirmDialog from "../ui/ConfirmDialog";
import { DataTable } from "../ui/DataTable";
import type { DataColumn } from "../ui/DataTable";
import InventoryItemModal from "./InventoryItemModal";
import StockMoveModal from "./StockMoveModal";
import InventoryHistoryModal from "./InventoryHistoryModal";
import StockBadge from "./StockBadge";
import InventoryCategoriesModal from "./InventoryCategoriesModal";
import type { HrDashboardData, HrInventoryItem, InventoryMoveType } from "@/hr/types";
import { jsonRequest, readError } from "@/hr/api";
import { money, monthLabel, qty } from "@/hr/format";
import { inventorySummary } from "@/hr/inventory";

type StockFilter = "all" | "low" | "out";
const ALL = "__all__";
const NONE = "__none__";

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-pressed={active}
      className={`shrink-0 whitespace-nowrap border-b-2 px-2 pb-1 text-[11px] font-bold transition ${active ? "border-indigo-500 text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
      {label}
    </button>
  );
}

/** One scrollable row of tabs: the funnels then the categories. */
function TabStrip({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const nudge = (dir: -1 | 1) => ref.current?.scrollBy({ left: dir * 220, behavior: "smooth" });
  const arrow = "grid h-5 w-5 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]";
  return (
    <div className="flex items-center gap-1 border-b border-[var(--border-card)]">
      <button onClick={() => nudge(-1)} className={arrow} aria-label="Scroll tabs left">
        <Icon d="m14 6-6 6 6 6" />
      </button>
      <div ref={ref} className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
      <button onClick={() => nudge(1)} className={arrow} aria-label="Scroll tabs right">
        <Icon d="m10 6 6 6-6 6" />
      </button>
    </div>
  );
}

export default function InventoryTab({ data, canManage, onRefresh }: {
  data: HrDashboardData;
  canManage: boolean;
  onRefresh: () => void;
}) {
  const snapshot = data.inventory;
  const categories = snapshot.categories ?? [];
  const [scope, setScope] = useState<string>(ALL);
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [search, setSearch] = useState("");
  const [itemForm, setItemForm] = useState<{ open: boolean; item: HrInventoryItem | null; categoryId: string | null }>({ open: false, item: null, categoryId: null });
  const [move, setMove] = useState<{ item: HrInventoryItem; mode: InventoryMoveType } | null>(null);
  const [history, setHistory] = useState<HrInventoryItem | null>(null);
  const [deleting, setDeleting] = useState<HrInventoryItem | null>(null);
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);

  const scoped = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return snapshot.items.filter((item) => {
      if (scope === NONE && item.categoryId) return false;
      if (scope !== ALL && scope !== NONE && item.categoryId !== scope) return false;
      if (stockFilter === "low" && !item.lowStock) return false;
      if (stockFilter === "out" && !item.outOfStock) return false;
      if (needle && `${item.name} ${item.category ?? ""}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [snapshot.items, scope, stockFilter, search]);

  const summary = inventorySummary(scoped);
  const focused = categories.find((c) => c.id === scope) ?? null;
  const heading = scope === ALL ? "All categories" : focused?.name ?? (scope === NONE ? "No category" : "Category");
  const hasLoose = snapshot.items.some((item) => !item.categoryId);
  // Tab order = board pin order, so the founder's split leads the strip.
  const tabs = useMemo(() => [...categories].sort((a, b) => Number(b.isBoard) - Number(a.isBoard) || a.order - b.order), [categories]);
  const toggleStock = (next: StockFilter) => setStockFilter((prev) => (prev === next ? "all" : next));
  const pick = (next: string) => {
    setScope(next);
    if (next === NONE && stockFilter !== "all") setStockFilter("all");
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await jsonRequest(`/api/human-resources/inventory/items/${deleting.id}`, "DELETE");
      if (!res.ok) throw new Error(await readError(res));
      setDeleting(null);
      onRefresh();
    } finally { setBusy(false); }
  };

  const columns: DataColumn<HrInventoryItem>[] = [
    {
      key: "name", label: "Item", sortValue: (r) => r.name,
      render: (r) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[var(--text-primary)]">{r.name}</span>
            <StockBadge item={r} />
          </div>
          {r.notes && <p className="max-w-[320px] truncate text-[10px] text-zinc-500">{r.notes}</p>}
        </div>
      ),
    },
    { key: "category", label: "Category", sortValue: (r) => r.category ?? "", render: (r) => <span className="text-zinc-500">{r.category ?? "—"}</span> },
    {
      key: "qty", label: "In stock", align: "right", sortValue: (r) => r.currentQty,
      render: (r) => <span className={`font-extrabold ${r.outOfStock ? "text-rose-500" : r.lowStock ? "text-amber-600 dark:text-amber-400" : ""}`}>{qty(r.currentQty, r.unit)}</span>,
    },
    { key: "reorder", label: "Reorder at", align: "right", sortValue: (r) => r.reorderLevel, render: (r) => <span className="text-zinc-500">{qty(r.reorderLevel, r.unit)}</span> },
    { key: "value", label: "Value", align: "right", sortValue: (r) => r.stockValue ?? 0, render: (r) => money(r.stockValue) },
    { key: "in", label: "In this month", align: "right", sortValue: (r) => r.purchasedThisMonth, render: (r) => <span className="text-emerald-600 dark:text-emerald-400">{qty(r.purchasedThisMonth, r.unit)}</span> },
    { key: "used", label: "Used", align: "right", sortValue: (r) => r.consumedThisMonth, render: (r) => <span className="text-amber-600 dark:text-amber-400">{qty(r.consumedThisMonth, r.unit)}</span> },
    {
      key: "actions", label: "", align: "right",
      render: (r) => (
        <div className="flex justify-end gap-1">
          <button onClick={() => setMove({ item: r, mode: "purchase" })} className="rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-500">In</button>
          <button onClick={() => setMove({ item: r, mode: "consumption" })} disabled={r.outOfStock} title={r.outOfStock ? "Nothing in stock" : "Record usage"} className="rounded-md bg-amber-500 px-2 py-1 text-[10px] font-bold text-white hover:bg-amber-400 disabled:opacity-40">Use</button>
          <button onClick={() => setHistory(r)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">History</button>
          {canManage && (
            <>
              <button onClick={() => setItemForm({ open: true, item: r, categoryId: r.categoryId })} className="rounded-md px-2 py-1 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Edit</button>
              <button onClick={() => setDeleting(r)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-rose-500 hover:bg-rose-500/10">Delete</button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--border-card)] pb-2">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-[var(--text-primary)]">Inventory</h3>
          <p className="text-[11px] text-[var(--text-secondary)]">{monthLabel(snapshot.month)} · pick a category tab to split the stock; every number follows it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="6" /><path d="m20 20-3.5-3.5" strokeLinecap="round" />
            </svg>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items…"
              className="w-44 rounded-lg border border-[var(--border-card)] bg-[var(--surface-soft)] py-1.5 pl-7 pr-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500" />
          </div>
          <button onClick={() => setManaging(true)} className="rounded-lg border border-[var(--border-card)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Categories</button>
          {canManage && (
            <button onClick={() => setItemForm({ open: true, item: null, categoryId: scope !== ALL && scope !== NONE ? scope : null })}
              className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500">+ Add item</button>
          )}
        </div>
      </div>

      <TabStrip>
        <FilterChip label={`All (${snapshot.items.length})`} active={scope === ALL} onClick={() => pick(ALL)} />
        {tabs.map((c) => (
          <FilterChip key={c.id} label={`${c.name} (${c.itemCount})`} active={scope === c.id} onClick={() => pick(c.id)} />
        ))}
        {hasLoose && <FilterChip label="No category" active={scope === NONE} onClick={() => pick(NONE)} />}
        <span className="mx-1 h-4 w-px shrink-0 self-center bg-[var(--border-card)]" />
        <FilterChip label="Low" active={stockFilter === "low"} onClick={() => toggleStock("low")} />
        <FilterChip label="Out" active={stockFilter === "out"} onClick={() => toggleStock("out")} />
        <FilterChip label="Reset" active={false} onClick={() => { setScope(ALL); setStockFilter("all"); }} />
      </TabStrip>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
          <span className="font-bold text-[var(--text-primary)]">{heading}</span>
          <span className="tabular-nums">{summary.itemCount} items</span>
          <span className="tabular-nums">{money(summary.stockValue)} value</span>
          {summary.lowStockCount > 0 && <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">{summary.lowStockCount} low</span>}
          {summary.outOfStockCount > 0 && <span className="font-semibold tabular-nums text-rose-500">{summary.outOfStockCount} out</span>}
          <span className="tabular-nums">{summary.movementCount} moves this month</span>
          {scope !== ALL && (
            <button onClick={() => pick(ALL)} className="font-bold text-indigo-500 hover:underline">Show all</button>
          )}
        </div>
      </div>

      <DataTable
        rows={scoped}
        columns={columns}
        rowKey={(r) => r.id}
        storeKey="hr.inventory.columns"
        minWidth={980}
        pageSize={50}
        empty={snapshot.items.length === 0 ? "No stock items yet — add the first one." : "Nothing matches this view."}
      />

      {itemForm.open && (
        <InventoryItemModal
          item={itemForm.item}
          categories={categories}
          initialCategoryId={itemForm.categoryId}
          onClose={() => setItemForm({ open: false, item: null, categoryId: null })}
          onSaved={onRefresh}
        />
      )}
      {move && <StockMoveModal item={move.item} mode={move.mode} onClose={() => setMove(null)} onSaved={onRefresh} />}
      {history && <InventoryHistoryModal item={history} canManage={canManage} onClose={() => setHistory(null)} onChanged={onRefresh} />}
      {managing && <InventoryCategoriesModal categories={categories} onClose={() => setManaging(false)} onChanged={onRefresh} />}

      <ConfirmDialog
        open={!!deleting}
        title="Delete inventory item?"
        message={<>Delete <b>{deleting?.name}</b>? Its stock history is kept but the item stops appearing in the list.</>}
        confirmLabel="Delete"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
