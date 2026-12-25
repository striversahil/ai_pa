"use client";

// ProductsTab.tsx — the catalogue: every product, its category, aliases and
// spec count, with the KYP JSON download in the header. Row click opens the
// editor drawer where everything (name, category, aliases, specs) is editable.
import React, { useMemo, useState } from "react";
import { ChevronRight, Download, FolderCog, Paperclip, Plus, Search } from "lucide-react";
import { field, fmtINR, ghostBtn, hueFor, label, panel, primaryBtn } from "../product-line-dashboard/helpers";
import type { ProductMutations } from "@/product-line/hooks";
import { matchesProductQuery } from "@/product-line/cache";
import type { KypProduct, LiveCatalog, Payload } from "@/product-line/types";
import { CategoryManager } from "./CategoryManager";
import { ProductEditor } from "./ProductEditor";
import { TableSkeleton } from "./Skeletons";

const errMsg = (e: unknown) => String((e as any)?.message ?? "request failed");

interface Props {
  payload: Payload | null;
  catalog: LiveCatalog | null;
  loading: boolean;
  canEdit: boolean;
  /** Catalogue mutations (optimistic — the row paints before the request). */
  mut: ProductMutations;
  onChanged: () => void;
  onExport: () => void;
  exporting: boolean;
  /** Management (full): may create/delete products and conclude them. */
  isFull?: boolean;
  /** Procurement raises a change request for a concluded product. */
  onRequest?: (product: KypProduct) => void;
  onConclude?: (product: KypProduct, concluded: boolean) => void;
}

export function ProductsTab({ payload, catalog, loading, canEdit, mut, onChanged, onExport, exporting, isFull = false, onRequest, onConclude }: Props) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [manageCats, setManageCats] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const rows = useMemo(() => {
    const products = catalog?.products ?? [];
    const counts = new Map((payload?.products ?? []).map((p) => [p.id, p]));
    return products
      .map((p) => ({
        product: p,
        guideCount: payload?.guide?.[p.id]?.length ?? Object.keys(p.props).length,
        rateCount: counts.get(p.id)?.rateCount ?? 0,
        bestPrice: counts.get(p.id)?.bestPrice ?? null,
        attachmentCount: counts.get(p.id)?.attachmentCount ?? 0,
      }))
      .filter((r) => (cat ? r.product.category === cat : true))
      // Local search over the in-browser catalogue — no query leaves the tab.
      .filter((r) => matchesProductQuery(r.product, q))
      .sort((a, b) => a.product.category.localeCompare(b.product.category) || a.product.label.localeCompare(b.product.label));
  }, [catalog, payload, q, cat]);

  const open = openId ? catalog?.products.find((p) => p.id === openId) ?? null : null;

  const create = async () => {
    const name = newName.trim();
    const category = (newCategory || catalog?.categories[0] || "").trim();
    if (!name || !category) { setErr("name and category are required"); return; }
    setBusy(true);
    setErr(null);
    try {
      const row = await mut.createProduct({ name, category });
      setNewName("");
      setCreating(false);
      onChanged();
      setOpenId(String((row as any)?.id ?? ""));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (product: KypProduct) => {
    setBusy(true);
    setErr(null);
    try {
      await mut.deleteProduct(product.id);
      setOpenId(null);
      onChanged();
    } catch (e) {
      // Server refuses when vendor quotes reference the product.
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-auto">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            className={`${field} w-full pl-9 sm:w-64`}
            placeholder="Search product, key, alias…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <select className={`${field} w-full sm:w-56`} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {(catalog?.categories ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">
          {rows.length} of {catalog?.products.length ?? 0} products
        </span>
        <div className="flex w-full flex-wrap items-center gap-2 md:ml-auto md:w-auto">
          <button type="button" className={ghostBtn} onClick={() => setManageCats(true)}>
            <FolderCog size={13} /> Categories
          </button>
          <button type="button" className={ghostBtn} onClick={onExport} disabled={exporting}>
            <Download size={13} /> {exporting ? "Building JSON…" : "Download KYP JSON"}
          </button>
          {isFull ? (
            <button type="button" className={primaryBtn} onClick={() => { setCreating(true); setNewCategory(cat || catalog?.categories[0] || ""); }}>
              <Plus size={13} /> New product
            </button>
          ) : null}
        </div>
      </div>

      {err ? <div className="text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}

      {creating ? (
        <div className={`${panel} flex flex-wrap items-end gap-2 p-3`}>
          <div className="w-full sm:min-w-56 sm:flex-1">
            <span className={label}>Product name</span>
            <input className={field} autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div className="w-full sm:w-64">
            <span className={label}>Category</span>
            <select className={field} value={newCategory} onChange={(e) => setNewCategory(e.target.value)}>
              {(catalog?.categories ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <button type="button" className={`${primaryBtn} w-full sm:w-auto`} disabled={busy} onClick={() => void create()}>Create</button>
          <button type="button" className={`${ghostBtn} w-full sm:w-auto`} onClick={() => { setCreating(false); setErr(null); }}>Cancel</button>
        </div>
      ) : null}

      <div className={`${panel} overflow-hidden`}>
        <div className="divide-y divide-[var(--border-card)]/60 md:hidden">
          {loading && !catalog ? <TableSkeleton rows={6} /> : rows.map(({ product, guideCount, rateCount, bestPrice, attachmentCount }) => (
            <button
              key={product.id}
              type="button"
              onClick={() => setOpenId(product.id)}
              className="w-full space-y-1.5 p-3 text-left transition-colors hover:bg-[var(--bg-input)]"
            >
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="break-words text-sm font-bold text-[var(--text-primary)]">{product.label}</span>
                    {product.concluded ? (
                      <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                        Concluded
                      </span>
                    ) : null}
                  </span>
                  <span className="block font-mono text-[10px] text-[var(--text-tertiary)]">{product.key}</span>
                </span>
                <ChevronRight size={15} className="mt-0.5 shrink-0 text-[var(--text-tertiary)]" />
              </span>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: hueFor(product.category) }} />
                  {product.category}
                </span>
                <span className="text-[var(--text-tertiary)]">· {guideCount} specs{product.required.length ? ` (${product.required.length} req)` : ""}</span>
                <span className="text-[var(--text-tertiary)]">· {rateCount} quotes</span>
                {attachmentCount ? <span className="text-[var(--text-tertiary)]">· <Paperclip size={10} className="inline" /> {attachmentCount}</span> : null}
                <span className="font-bold text-[var(--text-primary)]">· {fmtINR(bestPrice)}</span>
              </span>
              <span className="block text-[10px] text-[var(--text-tertiary)]">
                {product.aliases.length ? product.aliases.slice(0, 3).join(" · ") + (product.aliases.length > 3 ? ` +${product.aliases.length - 3}` : "") : "No aliases"}
              </span>
            </button>
          ))}
          {!rows.length && !loading ? (
            <div className="px-4 py-10 text-center text-xs text-[var(--text-tertiary)]">No products match this search.</div>
          ) : null}
        </div>
        <div className="hidden md:block">
          <div className="grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.6fr)_80px_90px_110px_28px] gap-2 px-4 py-2 border-b border-[var(--border-card)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">
            <span>Product</span><span>Category</span><span>Aliases</span><span className="text-right">Specs</span>
            <span className="text-right">Quotes</span><span className="text-right">Best rate</span><span />
          </div>
          {loading && !catalog ? <TableSkeleton rows={10} /> : (
            <div className="divide-y divide-[var(--border-card)]/60">
              {rows.map(({ product, guideCount, rateCount, bestPrice, attachmentCount }) => (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => setOpenId(product.id)}
                  className="w-full grid grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_minmax(0,1.6fr)_80px_90px_110px_28px] gap-2 px-4 py-2.5 text-left hover:bg-[var(--bg-input)] transition-colors"
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="block text-sm font-bold text-[var(--text-primary)] truncate">{product.label}</span>
                      {attachmentCount ? (
                        <span className="shrink-0 inline-flex items-center gap-0.5 rounded bg-[var(--bg-input)] px-1 py-0.5 text-[9px] font-bold text-[var(--text-tertiary)]" title={`${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"}`}>
                          <Paperclip size={9} /> {attachmentCount}
                        </span>
                      ) : null}
                      {product.concluded ? (
                        <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                          Concluded
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-[10px] font-mono text-[var(--text-tertiary)] truncate">{product.key}</span>
                  </span>
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: hueFor(product.category) }} />
                    <span className="text-[11px] text-[var(--text-secondary)] truncate">{product.category}</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-tertiary)] truncate">
                    {product.aliases.length ? product.aliases.slice(0, 3).join(" · ") + (product.aliases.length > 3 ? ` +${product.aliases.length - 3}` : "") : "—"}
                  </span>
                  <span className="text-right text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                    {guideCount}
                    {product.required.length ? <span className="text-[var(--color-danger)]">/{product.required.length}</span> : null}
                  </span>
                  <span className="text-right text-[11px] tabular-nums text-[var(--text-secondary)]">{rateCount}</span>
                  <span className="text-right text-[11px] font-bold tabular-nums text-[var(--text-primary)]">{fmtINR(bestPrice)}</span>
                  <span className="flex justify-end text-[var(--text-tertiary)]"><ChevronRight size={14} /></span>
                </button>
              ))}
              {!rows.length && !loading ? (
                <div className="px-4 py-10 text-center text-xs text-[var(--text-tertiary)]">No products match this search.</div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {manageCats ? (
        <CategoryManager
          categories={catalog?.categories ?? []}
          products={catalog?.products ?? []}
          canEdit={isFull}
          mut={mut}
          onClose={() => setManageCats(false)}
          onChanged={onChanged}
        />
      ) : null}

      {open ? (
        <ProductEditor
          product={open}
          guide={payload?.guide?.[open.id] ?? []}
          categories={catalog?.categories ?? []}
          canEdit={canEdit && (!open.concluded || isFull)}
          canEditAttachments={canEdit}
          mut={mut}
          onClose={() => setOpenId(null)}
          onChanged={onChanged}
          onDelete={() => void remove(open)}
          isFull={isFull}
          onConclude={onConclude ? (c) => onConclude(open, c) : undefined}
          onRequest={onRequest ? () => onRequest(open) : undefined}
        />
      ) : null}
    </div>
  );
}
