"use client";

// InventoryTable.tsx — one row per Product Line variant (server-paged).
import React from "react";
import { ArrowRightLeft, ChevronRight } from "lucide-react";
import { Empty, Pill, Qty, SpecChips } from "./shared";
import { iconBtn } from "@/components/ui/tokens";
import { money, STATUS_LABEL, statusClass } from "@/stock/format";
import type { CatalogProduct, StockLine } from "@/stock/types";

const COLS = "minmax(180px,1.4fr) minmax(150px,1.2fr) 78px 78px 84px 84px 92px 92px 64px 92px 56px";
const cell = "px-2.5 py-2 text-[11px] text-[var(--text-secondary)] truncate";
const num = "px-2.5 py-2 text-[11px] text-right tabular-nums text-[var(--text-primary)] whitespace-nowrap";

export function InventoryTable({
  rows, loading, catalog, onOpen, onMove, canEdit, reorder = false,
}: {
  rows: StockLine[];
  loading: boolean;
  catalog: CatalogProduct[];
  onOpen: (id: string) => void;
  onMove: (item: StockLine) => void;
  canEdit: boolean;
  reorder?: boolean;
}) {
  const productById = React.useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);

  if (loading && !rows.length) {
    return <div className="space-y-1.5 py-3">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-9 animate-pulse rounded-lg bg-[var(--bg-input)]" />)}</div>;
  }
  if (!rows.length) {
    return <Empty title="No variants match" hint="Change the filters, or add a variant from a Product Line product." />;
  }

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[1080px]">
        <div className="grid items-center border-b border-[var(--border-card)] bg-[var(--surface-sunken)]" style={{ gridTemplateColumns: COLS }}>
          {["Variant", "Specs", "On hand", "Reserved", "Available", "Reorder", reorder ? "To order" : "Value", "Avg cost", "Status", "Last move", ""].map((h, i) => (
            <div key={`${h}-${i}`} className={`${i >= 2 && i <= 9 ? "px-2.5 py-1.5 text-right" : "px-2.5 py-1.5"} text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]`}>{h}</div>
          ))}
        </div>
        {rows.map((r) => {
          const product = productById.get(r.productItemId) ?? null;
          return (
            <div
              key={r.id}
              role="button"
              tabIndex={0}
              onClick={() => onOpen(r.id)}
              onKeyDown={(e) => { if (e.key === "Enter") onOpen(r.id); }}
              className="grid cursor-pointer items-center border-b border-[var(--border-card)] last:border-0 hover:bg-[var(--surface-sunken)]/60"
              style={{ gridTemplateColumns: COLS }}
            >
              <div className={`${cell} min-w-0`}>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold text-[var(--color-brand-indigo)]">{r.sku}</span>
                  {r.active ? null : <Pill>inactive</Pill>}
                </div>
                <div className="truncate font-semibold text-[var(--text-primary)]" title={r.productName}>{r.productName}</div>
                <div className="truncate text-[10px] text-[var(--text-tertiary)]">{r.category}{r.brand ? ` · ${r.brand}` : ""}</div>
              </div>
              <div className={`${cell} min-w-0`}><SpecChips values={r.attrValues} product={product} max={3} /></div>
              <div className={num}><Qty n={r.onHand} unit={r.unit} /></div>
              <div className={`${num} opacity-70`}>{r.reserved ? <Qty n={r.reserved} /> : "—"}</div>
              <div className={`${num} font-semibold`}><Qty n={r.available} /></div>
              <div className={num}>{r.reorderLevel || "—"}</div>
              {reorder ? (
                <div className={`${num} font-bold text-[var(--color-warning)]`}>{r.pendingToOrder || "—"}</div>
              ) : (
                <div className={num}>{money(r.stockValue)}</div>
              )}
              <div className={num}>{money(r.avgCost)}</div>
              <div className="px-2.5 py-2"><span className={`inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-bold ${statusClass(r.status)}`}>{STATUS_LABEL[r.status]}</span></div>
              <div className={`${cell} whitespace-nowrap`}>{r.lastMoveDay || "never"}</div>
              <div className="flex items-center justify-end gap-1 pr-2">
                {canEdit ? (
                  <button
                    type="button"
                    className={iconBtn}
                    title="Post a movement for this variant"
                    onClick={(e) => { e.stopPropagation(); onMove(r); }}
                  >
                    <ArrowRightLeft size={13} />
                  </button>
                ) : null}
                <ChevronRight size={14} className="text-[var(--text-tertiary)]" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
