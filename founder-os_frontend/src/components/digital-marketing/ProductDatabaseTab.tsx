"use client";

// ProductDatabaseTab.tsx — Digital Marketing › Product Database tab.
// Search/filter the Product Line catalogue and manage General + type-wise
// images, videos, PDFs, files and collateral links per product.
import React, { useMemo, useState } from "react";
import { Paperclip, Search } from "lucide-react";
import { field, panel } from "@/components/ui/tokens";
import { useDmProductDatabase } from "@/digital-marketing/hooks";
import type { DmProductDatabaseProduct } from "@/digital-marketing/types";
import { ProductDatabaseDetail } from "./ProductDatabaseDetail";
import { OrderSheetTemplateEditor } from "./OrderSheetTemplateEditor";

function matches(product: DmProductDatabaseProduct, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [product.label, product.key, product.category, product.typeSpecLabel, ...product.aliases]
    .some((v) => String(v ?? "").toLowerCase().includes(q));
}

export function ProductDatabaseTab() {
  const payload = useDmProductDatabase();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [showTemplate, setShowTemplate] = useState(false);

  const products = payload.data?.products ?? [];
  const filtered = useMemo(
    () => products
      .filter((p) => (category ? p.category === category : true))
      .filter((p) => matches(p, query))
      .sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label)),
    [products, query, category],
  );
  const selected = products.find((p) => p.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative w-full sm:w-auto sm:min-w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            className={`${field} w-full pl-9`}
            placeholder="Search product, key, category or alias…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select className={`${field} w-full sm:w-64`} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {(payload.data?.categories ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">
          {filtered.length} of {products.length} product{products.length === 1 ? "" : "s"}
        </span>
        <button
          type="button"
          onClick={() => setShowTemplate((v) => !v)}
          className="ml-auto rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-input)]"
        >
          {showTemplate ? "Hide order sheet template" : "Order sheet template"}
        </button>
      </div>

      {showTemplate ? <OrderSheetTemplateEditor products={products} /> : null}

      {payload.error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 text-xs font-semibold text-rose-500">
          Failed to load product database: {String((payload.error as any)?.message ?? payload.error)}{" "}
          <button type="button" className="underline" onClick={() => payload.refresh()}>Retry</button>
        </div>
      ) : null}

      {payload.loading && !payload.data ? (
        <div className={`${panel} p-6 text-center text-xs text-[var(--text-tertiary)]`}>Loading product database…</div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
          <div className={`${panel} max-h-[70vh] overflow-y-auto`}>
            {filtered.length ? (
              <div className="divide-y divide-[var(--border-card)]/60">
                {filtered.map((p) => {
                  const active = selected?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className={`w-full space-y-1 p-3 text-left transition-colors hover:bg-[var(--bg-input)] ${active ? "bg-[var(--bg-input)]" : ""}`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-bold text-[var(--text-primary)]">{p.label}</span>
                          <span className="block truncate font-mono text-[10px] text-[var(--text-tertiary)]">{p.key}</span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text-tertiary)]" title={`${p.attachmentCount} attachment${p.attachmentCount === 1 ? "" : "s"}`}>
                          <Paperclip size={10} /> {p.attachmentCount}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-tertiary)]">
                        <span>{p.category}</span>
                        {p.typeSpecKey ? <span>· {p.typeSpecLabel || p.typeSpecKey}: {p.typeChoices.length}</span> : null}
                        {p.orderSheetEnabled ? <span className="font-semibold text-[var(--color-brand-indigo)]">· order sheet approved</span> : null}
                        {p.concluded ? <span className="text-amber-600 dark:text-amber-400">· concluded</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-[var(--text-tertiary)]">No products match this search.</div>
            )}
          </div>

          {selected ? (
            <ProductDatabaseDetail
              key={selected.id}
              product={selected}
              onChanged={() => payload.refresh()}
            />
          ) : (
            <div className={`${panel} p-6 text-center text-xs text-[var(--text-tertiary)]`}>Pick a product to manage its attachments.</div>
          )}
        </div>
      )}
    </div>
  );
}
