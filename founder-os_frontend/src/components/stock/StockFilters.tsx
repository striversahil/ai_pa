"use client";

// StockFilters.tsx — the inventory query bar. Every control is server-side;
// the spec predicates ride the typed StockItemSpec index (never a table scan).
import React from "react";
import { Plus, Search, X } from "lucide-react";
import { SearchSelect, type SearchOption } from "@/components/ui/SearchSelect";
import { ghostBtn, iconBtn, label } from "@/components/ui/tokens";
import { SPEC_OPS, specToExpr, type SpecFilter } from "@/stock/spec-expr";
import type { CatalogProduct, StockLocationSummary } from "@/stock/types";

export interface StockFilterState {
  q: string;
  category: string;
  product: string;
  status: string;
  sort: string;
  location: string;
  specs: SpecFilter[];
}

export const EMPTY_STOCK_FILTERS: StockFilterState = {
  q: "", category: "", product: "", status: "", sort: "sku", location: "", specs: [],
};

export function activeFilterCount(f: StockFilterState): number {
  return [f.category, f.product, f.status, f.location].filter(Boolean).length + f.specs.length;
}

const SORTS: SearchOption[] = [
  { value: "sku", label: "SKU" },
  { value: "name", label: "Product" },
  { value: "onhand", label: "On hand (high→low)" },
  { value: "value", label: "Stock value (high→low)" },
  { value: "moved", label: "Last movement" },
  { value: "pending", label: "To order (high→low)" },
];

export function StockFilters({
  value, onChange, categories, products, locations, showStatus = true,
}: {
  value: StockFilterState;
  onChange: (next: StockFilterState) => void;
  categories: string[];
  products: CatalogProduct[];
  locations: StockLocationSummary[];
  showStatus?: boolean;
}) {
  const patch = (p: Partial<StockFilterState>) => onChange({ ...value, ...p });
  const product = products.find((p) => p.key === value.product) ?? null;
  const specKeys = product ? Object.keys(product.props) : [];

  const addSpec = () => patch({ specs: [...value.specs, { key: specKeys[0] ?? "brand", op: "eq", value: "" }] });
  const setSpec = (i: number, p: Partial<SpecFilter>) =>
    patch({ specs: value.specs.map((s, j) => (j === i ? { ...s, ...p } : s)) });

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
        <label className="col-span-2 flex items-center gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5">
          <Search size={13} className="text-[var(--text-tertiary)]" />
          <input
            className="w-full bg-transparent py-2 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            placeholder="SKU, product, spec, brand, barcode…"
            value={value.q}
            onChange={(e) => patch({ q: e.target.value })}
          />
        </label>
        <SearchSelect
          options={[{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))]}
          value={value.category}
          onChange={(v) => patch({ category: v })}
          placeholder="Category"
        />
        <SearchSelect
          options={[{ value: "", label: "All products" }, ...products.map((p) => ({ value: p.key, label: p.label, hint: p.category }))]}
          value={value.product}
          onChange={(v) => patch({ product: v, specs: [] })}
          placeholder="Product"
        />
        {showStatus ? (
          <SearchSelect
            options={[
              { value: "", label: "All stock" },
              { value: "out", label: "Out of stock" },
              { value: "low", label: "Low stock" },
              { value: "reorder", label: "Needs ordering" },
              { value: "ok", label: "Healthy" },
            ]}
            value={value.status}
            onChange={(v) => patch({ status: v })}
            placeholder="Status"
          />
        ) : (
          <SearchSelect options={SORTS} value={value.sort} onChange={(v) => patch({ sort: v })} placeholder="Sort" />
        )}
        <SearchSelect
          options={[{ value: "", label: "All locations" }, ...locations.map((l) => ({ value: l.id, label: l.name, hint: l.kind }))]}
          value={value.location}
          onChange={(v) => patch({ location: v })}
          placeholder="Location"
        />
      </div>

      {showStatus ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className={label}>Specs</span>
          {value.specs.map((s, i) => (
            <span key={i} className="flex items-center gap-1 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] px-1.5 py-1">
              {specKeys.length ? (
                <select className="bg-transparent text-[11px] font-semibold text-[var(--text-primary)] outline-none" value={s.key} onChange={(e) => setSpec(i, { key: e.target.value })}>
                  {specKeys.map((k) => <option key={k} value={k}>{product?.props[k]?.label ?? k}</option>)}
                </select>
              ) : (
                <input className="w-28 bg-transparent text-[11px] font-semibold outline-none" value={s.key} onChange={(e) => setSpec(i, { key: e.target.value })} placeholder="spec key" />
              )}
              <select className="bg-transparent text-[11px] text-[var(--text-secondary)] outline-none" value={s.op} onChange={(e) => setSpec(i, { op: e.target.value as SpecFilter["op"] })}>
                {SPEC_OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <input className="w-24 bg-transparent text-[11px] outline-none" value={s.value} onChange={(e) => setSpec(i, { value: e.target.value })} placeholder={SPEC_OPS.find((o) => o.value === s.op)?.hint} />
              <button type="button" className={iconBtn} aria-label="Remove spec filter" onClick={() => patch({ specs: value.specs.filter((_, j) => j !== i) })}>
                <X size={11} />
              </button>
            </span>
          ))}
          <button type="button" className={ghostBtn} onClick={addSpec}><Plus size={12} /> Add spec</button>
          <span className="ml-auto flex items-center gap-2">
            <button type="button" className={ghostBtn} onClick={() => onChange({ ...EMPTY_STOCK_FILTERS, q: value.q })}>Clear</button>
          </span>
        </div>
      ) : null}

      {value.specs.length ? (
        <div className="flex flex-wrap gap-1 text-[10px] text-[var(--text-tertiary)]">
          {value.specs.map((s) => <span key={specToExpr(s)} className="rounded bg-[var(--bg-input)] px-1.5 py-0.5 font-mono">{specToExpr(s)}</span>)}
        </div>
      ) : null}
    </div>
  );
}
