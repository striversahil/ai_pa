"use client";

// OrderSheetsTab.tsx — Product Line › Order sheets (Management + Procurement).
// Toggle products on for a printable Product Order Sheet and preview/PDF the
// rendered HTML template per type value.
import React, { useMemo, useState } from "react";
import { FileText, Search } from "lucide-react";
import { field, label, panel } from "@/components/ui/tokens";
import { OrderSheetViewer } from "@/components/order-sheet/OrderSheetViewer";
import type { ProductMutations } from "@/product-line/hooks";
import type { LiveCatalog } from "@/product-line/types";

const errMsg = (e: unknown) => String((e as any)?.message ?? "save failed");

export function OrderSheetsTab({ catalog, mut, canEdit }: {
  catalog: LiveCatalog | null;
  mut: ProductMutations;
  canEdit: boolean;
}) {
  const products = catalog?.products ?? [];
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [busyId, setBusyId] = useState("");
  const [err, setErr] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((p) => (category ? p.category === category : true))
      .filter((p) => !q || [p.label, p.key, p.category, ...p.aliases].some((v) => String(v ?? "").toLowerCase().includes(q)));
  }, [products, query, category]);
  const selected = products.find((p) => p.id === selectedId) ?? filtered.find((p) => p.orderSheetEnabled) ?? filtered[0] ?? null;

  const toggle = async (id: string, next: boolean) => {
    if (!canEdit || busyId) return;
    setBusyId(id); setErr("");
    try { await mut.saveProduct(id, { orderSheetEnabled: next }); }
    catch (e) { setErr(errMsg(e)); }
    finally { setBusyId(""); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative w-full sm:w-auto sm:min-w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input className={`${field} w-full pl-9`} placeholder="Search product, key, category or alias…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select className={`${field} w-full sm:w-56`} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {(catalog?.categories ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">
          {products.filter((p) => p.orderSheetEnabled).length} enabled · {filtered.length} shown
        </span>
      </div>

      {err ? <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,330px)_minmax(0,1fr)]">
        <div className={`${panel} max-h-[75vh] overflow-y-auto`}>
          {filtered.length ? (
            <div className="divide-y divide-[var(--border-card)]/60">
              {filtered.map((p) => {
                const active = selected?.id === p.id;
                const enabled = !!p.orderSheetEnabled;
                return (
                  <div key={p.id} className={`flex items-start gap-2 p-3 transition-colors ${active ? "bg-[var(--bg-input)]" : ""}`}>
                    <button type="button" onClick={() => setSelectedId(p.id)} className="min-w-0 flex-1 space-y-0.5 text-left">
                      <span className="block truncate text-sm font-bold text-[var(--text-primary)]">{p.label}</span>
                      <span className="block truncate font-mono text-[10px] text-[var(--text-tertiary)]">{p.key}</span>
                      <span className="block text-[10px] text-[var(--text-tertiary)]">
                        {p.category} · {p.typeSpecKey ? `type: ${p.props[p.typeSpecKey]?.label ?? p.typeSpecKey}` : "no type spec"}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit || busyId === p.id}
                      onClick={() => void toggle(p.id, !enabled)}
                      title={canEdit ? (enabled ? "Turn order sheet off" : "Turn order sheet on") : "Read-only"}
                      className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors disabled:opacity-50 ${
                        enabled
                          ? "border-[var(--color-brand-indigo)] bg-[color-mix(in_srgb,var(--color-brand-indigo)_12%,transparent)] text-[var(--color-brand-indigo)]"
                          : "border-[var(--border-card)] text-[var(--text-tertiary)] hover:bg-[var(--bg-card)]"
                      }`}
                    >
                      {enabled ? "On" : "Off"}
                    </button>
                  </div>
                );
              })}
              {!filtered.length ? <div className="p-6 text-center text-xs text-[var(--text-tertiary)]">No products match this search.</div> : null}
            </div>
          ) : <div className="p-6 text-center text-xs text-[var(--text-tertiary)]">No products yet.</div>}
        </div>

        <div className={`${panel} p-3`}>
          {selected ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-[var(--text-primary)]">{selected.label}</h3>
                  <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                    <span className="font-mono text-[10px] text-[var(--text-tertiary)]">{selected.key}</span> · {selected.category}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!canEdit || busyId === selected.id}
                  onClick={() => void toggle(selected.id, !selected.orderSheetEnabled)}
                  className="rounded-xl border border-[var(--border-card)] px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--bg-input)] disabled:opacity-50"
                >
                  {selected.orderSheetEnabled ? "Order sheet On — turn off" : "Turn order sheet on"}
                </button>
              </div>
              {selected.orderSheetEnabled ? (
                <OrderSheetViewer productId={selected.id} />
              ) : (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--border-card)] p-10 text-center">
                  <FileText size={20} className="text-[var(--text-tertiary)]" />
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">This product is not on the order sheet list.</p>
                  <p className="max-w-md text-[11px] text-[var(--text-tertiary)]">
                    Turn the order sheet on to preview its HTML submission form, variant tabs, diagrams/photos and printable PDF.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="p-10 text-center text-xs text-[var(--text-tertiary)]">Pick a product to preview its order sheet.</div>
          )}
        </div>
      </div>
      <p className="text-[10px] text-[var(--text-tertiary)]">
        Attachments tagged <span className="font-semibold">Diagram</span> / <span className="font-semibold">Product photo</span> per type feed the order sheet media panels. The base HTML/CSS template lives in Digital Marketing → Product Database → Order sheet template.
      </p>
    </div>
  );
}
