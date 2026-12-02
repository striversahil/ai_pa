"use client";

// Inventory — the category split is the surface: a horizontal board of
// category columns on top (one roll-up each), a chip row to focus any
// category, and one dense table of the focused slice below. The KPI strip
// describes whatever is in view, so switching category re-scopes the numbers
// as well as the rows.
import React, { useMemo, useState } from "react";
import ConfirmDialog from "../ui/ConfirmDialog";
import { DataTable } from "../ui/DataTable";
import type { DataColumn } from "../ui/DataTable";
import InventoryItemModal from "./InventoryItemModal";
import StockMoveModal from "./StockMoveModal";
import InventoryHistoryModal from "./InventoryHistoryModal";
import InventoryBoard, { StockBadge } from "./InventoryBoard";
import InventoryCategoriesModal from "./InventoryCategoriesModal";
import type { HrDashboardData, HrInventoryItem, InventoryMoveType } from "@/hr/types";
import { jsonRequest, readError } from "@/hr/api";
import { money, monthLabel, qty } from "@/hr/format";
import { inventorySummary } from "@/hr/inventory";

type StockFilter = "all" | "low" | "out";
const ALL = "__all__";
const NONE = "__none__";

const TONE = {
  neutral: { icon: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-300", value: "" },
  amber: { icon: "bg-amber-500/10 text-amber-600 dark:text-amber-400", value: "text-amber-600 dark:text-amber-400" },
  rose: { icon: "bg-rose-500/10 text-rose-500", value: "text-rose-500" },
  indigo: { icon: "bg-indigo-500/10 text-indigo-500", value: "" },
} as const;

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d={d} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Kpi({ label, value, hint, tone = "neutral", icon, active, onClick }: {
  label: string;
  value: string;
  hint: string;
  tone?: keyof typeof TONE;
  icon: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const t = TONE[tone];
  const body = (
    <>
      <div className="flex items-center gap-1.5">
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${t.icon}`}><Icon d={icon} /></span>
        <span className="truncate text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">{label}</span>
      </div>
      <div className={`mt-1 text-xl font-extrabold tabular-nums text-[var(--text-primary)] ${t.value}`}>{value}</div>
      <div className="truncate text-[10px] text-[var(--text-secondary)]">{hint}</div>
    </>
  );
  const skin = `rounded-xl border bg-[var(--bg-card)] p-2.5 text-left transition ${active ? "border-indigo-500 ring-1 ring-indigo-500/30" : "border-[var(--border-card)]"}`;
  if (onClick) {
    return <button type="button" onClick={onClick} className={`${skin} hover:shadow-sm`}>{body}</button>;
  }
  return <div className={skin}>{body}</div>;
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
      if (needle && !`${item.name} ${item.category ?? ""}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [snapshot.items, scope, stockFilter, search]);

  const summary = inventorySummary(scoped);
  const focused = categories.find((c) => c.id === scope) ?? null;
  const heading = scope === ALL ? "All categories" : focused?.name ?? (scope === NONE ? "No category" : "Category");
  const toggleStock = (next: StockFilter) => setStockFilter((prev) => (prev === next ? "all" : next));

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
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-[var(--text-primary)]">Inventory</h3>
          <p className="text-[11px] text-[var(--text-secondary)]">{monthLabel(snapshot.month)} · each category is its own column and its own roll-up.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="6" /><path d="m20 20-3.5-3.5" strokeLinecap="round" />
            </svg>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items…"
              className="w-44 rounded-lg border border-[var(--border-card)] bg-[var(--surface-soft)] py-1.5 pl-7 pr-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-500" />
          </div>
          <div className="flex rounded-lg border border-[var(--border-card)] bg-[var(--surface-soft)] p-0.5">
            {([["all", "All"], ["low", "Low"], ["out", "Out"]] as const).map(([key, label]) => (
              <button key={key} onClick={() => setStockFilter(key)}
                className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${stockFilter === key ? "bg-white text-[var(--text-primary)] shadow-sm dark:bg-zinc-700" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
                {label}
              </button>
            ))}
          </div>
          <button onClick={() => setManaging(true)} className="rounded-lg border border-[var(--border-card)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Categories</button>
          {canManage && (
            <button onClick={() => setItemForm({ open: true, item: null, categoryId: scope !== ALL && scope !== NONE ? scope : null })}
              className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500">+ Add item</button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Kpi label="Items" value={String(summary.itemCount)} hint={scope === ALL ? "in inventory" : heading}
          icon="M4 7l8-4 8 4-8 4-8-4Zm0 5 8 4 8-4M4 17l8 4 8-4" tone="indigo" />
        <Kpi label="Stock value" value={money(summary.stockValue)} hint="at unit cost"
          icon="M6 4h9a3 3 0 0 1 0 6H6m0 0h9a3 3 0 0 1 0 6H6m0-12v12M4 4v16" />
        <Kpi label="Low stock" value={String(summary.lowStockCount)} hint={stockFilter === "low" ? "showing low stock" : "at or below reorder"}
          icon="M12 9v4m0 3h.01M10.3 4.3 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z"
          tone="amber" active={stockFilter === "low"} onClick={() => toggleStock("low")} />
        <Kpi label="Out of stock" value={String(summary.outOfStockCount)} hint={stockFilter === "out" ? "showing empty items" : "nothing left"}
          icon="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-4-9h8"
          tone="rose" active={stockFilter === "out"} onClick={() => toggleStock("out")} />
        <Kpi label="Movements" value={String(summary.movementCount)} hint="this month"
          icon="M3 17l5-5 4 3 6-7M14 8h4v4" />
      </div>

      {categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">Focus</span>
          <button onClick={() => setScope(ALL)}
            className={`rounded-full border px-2 py-0.5 text-[11px] font-bold transition ${scope === ALL ? "border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300" : "border-[var(--border-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
            All
          </button>
          {categories.map((c) => (
            <button key={c.id} onClick={() => setScope(c.id)}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition ${scope === c.id ? "border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300" : "border-[var(--border-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
              {c.name}
              <span className="tabular-nums opacity-60">{c.itemCount}</span>
            </button>
          ))}
          {categories.some((c) => snapshot.items.some((i) => !i.categoryId)) && (
            <button onClick={() => setScope(NONE)}
              className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${scope === NONE ? "border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300" : "border-[var(--border-card)] text-[var(--text-secondary)]"}`}>
              No category
            </button>
          )}
        </div>
      )}

      <InventoryBoard
        categories={categories}
        items={snapshot.items}
        focusedId={scope === ALL ? null : scope === NONE ? null : scope}
        canManage={canManage}
        onFocus={(id) => setScope((prev) => (prev === (id || NONE) ? ALL : id || NONE))}
        onAddTo={(categoryId) => setItemForm({ open: true, item: null, categoryId: categoryId || null })}
        onOpen={(item) => setHistory(item)}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-[var(--text-primary)]">{heading}</span>
          <span className="rounded-full bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[var(--text-secondary)]">{scoped.length}</span>
          {scope !== ALL && (
            <button onClick={() => setScope(ALL)} className="rounded-md border border-[var(--border-card)] px-2 py-0.5 text-[10px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">Show all</button>
          )}
        </div>
        <span className="text-[10px] text-[var(--text-secondary)]">{summary.lowStockCount} low · {summary.outOfStockCount} out · {summary.movementCount} moves</span>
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
