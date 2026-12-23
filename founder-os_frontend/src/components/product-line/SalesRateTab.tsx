"use client";

// SalesRateTab.tsx — management's "Sales Rate": the final SELLING price per
// product spec, shown to the sales team and used as the default quote line
// rate. Authored the same way vendor rates are: copy the prompt, paste the AI's
// spec-corrected JSON, or run the price chat. Management-only (the route gate).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardPaste, MessageSquareCode, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui";
import { productLineApi } from "@/product-line/api";
import type { KypProduct, LiveCatalog, SellingRateRow } from "@/product-line/types";
import { field, fmtINR, ghostBtn, label, panel, primaryBtn, dangerBtn } from "../product-line-dashboard/helpers";
import PriceChat from "./PriceChat";

const errMsg = (e: unknown) => String((e as any)?.message ?? "request failed");

/** The prompt management copies for an AI agent to spec-correct selling prices. */
export const SALES_RATE_PROMPT = [
  "You are pricing our flour-mill spare-parts catalogue for the sales team.",
  "For each item below, map it to ONE catalogue product and its exact SPEC values, then give the final selling price (what we charge the customer).",
  "Reply ONLY as a JSON array of rows:",
  '[{"product":"<product label or key>","attrs":{"<specKey>":"<value>"},"price":<number>,"unit":"<unit>","notes":"<optional>"}]',
  "Items:",
  "",
].join("\n");

export function SalesRateTab({ catalog, products }: { catalog: LiveCatalog | null; products: KypProduct[] }) {
  const [rows, setRows] = useState<SellingRateRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [productId, setProductId] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("");
  const [notes, setNotes] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteJson, setPasteJson] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true); setErr(null);
    try { setRows((await productLineApi.sellingRates()).rows); }
    catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const add = async () => {
    const p = Number(price);
    if (!(p > 0)) { setErr("Enter a price."); return; }
    setBusy(true); setErr(null);
    try {
      await productLineApi.createSellingRate({ productId: productId || null, pricePerUnit: p, unit, notes });
      setPrice(""); setNotes(""); setToast("Selling price added.");
      await load();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const del = async (id: string) => {
    setBusy(true); setErr(null);
    try { await productLineApi.deleteSellingRate(id); await load(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const runImport = async () => {
    setBusy(true); setErr(null);
    try {
      const out = await productLineApi.importSellingRates(pasteJson, "Sales Rate paste");
      setToast(`Imported ${out.created} of ${out.total}${out.failed.length ? ` · ${out.failed.length} skipped` : ""}.`);
      setPasteOpen(false); setPasteJson("");
      await load();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const applyChatRows = async (json: string) => {
    const out = await productLineApi.importSellingRates(json, "Sales Rate chat");
    setToast(`Applied ${out.created} price row${out.created === 1 ? "" : "s"}.`);
    await load();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[11px] text-[var(--text-tertiary)]">
          The final selling price per product spec — this is what the sales team quotes against.
        </p>
        <div className="flex w-full flex-wrap items-center gap-2 md:ml-auto md:w-auto">
          <button type="button" className={ghostBtn} onClick={() => void navigator.clipboard.writeText(SALES_RATE_PROMPT).then(() => setToast("Sales Rate prompt copied.")).catch(() => setErr("Could not copy."))}>
            <MessageSquareCode size={13} /> Copy prompt
          </button>
          <button type="button" className={ghostBtn} onClick={() => setPasteOpen((v) => !v)}>
            <ClipboardPaste size={13} /> Paste AI rates
          </button>
          <button type="button" className={ghostBtn} onClick={() => setChatOpen(true)}>
            <Sparkles size={13} /> Price chat
          </button>
          <button type="button" className={ghostBtn} onClick={() => void load()} disabled={busy} aria-label="Refresh"><RefreshCw size={13} /></button>
        </div>
      </div>

      {err ? <div className="text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}
      {toast ? <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{toast}</div> : null}

      <div className={`${panel} flex flex-wrap items-end gap-2 p-3`}>
        <div className="w-full sm:min-w-52 sm:flex-1">
          <span className={label}>Product</span>
          <select className={field} value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">All specs (product-level)</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
        <div className="w-[calc(50%-0.25rem)] sm:w-32">
          <span className={label}>Selling price</span>
          <input className={field} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="₹" />
        </div>
        <div className="w-[calc(50%-0.25rem)] sm:w-24">
          <span className={label}>Unit</span>
          <input className={field} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="pcs" />
        </div>
        <div className="w-full sm:min-w-40 sm:flex-1">
          <span className={label}>Note</span>
          <input className={field} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="optional" />
        </div>
        <button type="button" className={`${primaryBtn} w-full sm:w-auto`} disabled={busy} onClick={() => void add()}><Plus size={13} /> Add</button>
      </div>

      {pasteOpen ? (
        <div className={`${panel} p-3 space-y-2`}>
          <span className={label}>Paste the AI&apos;s JSON array of selling-price rows</span>
          <textarea className={`${field} font-mono text-[11px] h-40`} value={pasteJson} onChange={(e) => setPasteJson(e.target.value)} placeholder='[{"product":"...","attrs":{"brand":"PIX"},"price":1200,"unit":"pcs"}]' />
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button type="button" className={`${primaryBtn} w-full sm:w-auto`} disabled={busy || !pasteJson.trim()} onClick={() => void runImport()}>Import</button>
            <button type="button" className={`${ghostBtn} w-full sm:w-auto`} onClick={() => { setPasteOpen(false); setPasteJson(""); }}>Cancel</button>
          </div>
        </div>
      ) : null}

      <div className={`${panel} overflow-hidden`}>
        <div className="divide-y divide-[var(--border-card)]/60 md:hidden">
          {rows.map((r) => (
            <div key={r.id} className="space-y-1.5 p-3">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="block break-words text-[12px] font-semibold text-[var(--text-primary)]">{r.productId ? (byId.get(r.productId)?.label ?? r.productId) : "—"}</span>
                  <span className="block break-words font-mono text-[10px] text-[var(--text-tertiary)]">{r.attrKey || "all specs"}</span>
                </span>
                <button type="button" className={dangerBtn} onClick={() => setConfirmId(r.id)} aria-label="Delete"><Trash2 size={12} /></button>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                <span className="text-sm font-bold tabular-nums text-[var(--text-primary)]">{fmtINR(r.pricePerUnit)}</span>
                <span>· {r.unit || "—"}</span>
                <span className="text-[10px] text-[var(--text-tertiary)]">· {String(r.updatedAt ?? "").slice(0, 10)}</span>
              </div>
            </div>
          ))}
          {!rows.length && !busy ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-tertiary)]">No selling prices yet.</div>
          ) : null}
        </div>
        <div className="hidden md:block">
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_110px_90px_90px_40px] gap-2 px-4 py-2 border-b border-[var(--border-card)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">
            <span>Product</span><span>Spec</span><span className="text-right">Selling price</span><span>Unit</span><span>Updated</span><span />
          </div>
          <div className="divide-y divide-[var(--border-card)]/60">
            {rows.map((r) => (
              <div key={r.id} className="grid grid-cols-[minmax(0,2fr)_minmax(0,2fr)_110px_90px_90px_40px] gap-2 px-4 py-2 items-center">
                <span className="text-[12px] font-semibold text-[var(--text-primary)] truncate">{r.productId ? (byId.get(r.productId)?.label ?? r.productId) : "—"}</span>
                <span className="text-[11px] font-mono text-[var(--text-tertiary)] truncate">{r.attrKey || "all specs"}</span>
                <span className="text-right text-[12px] font-bold tabular-nums text-[var(--text-primary)]">{fmtINR(r.pricePerUnit)}</span>
                <span className="text-[11px] text-[var(--text-secondary)]">{r.unit || "—"}</span>
                <span className="text-[10px] text-[var(--text-tertiary)]">{String(r.updatedAt ?? "").slice(0, 10)}</span>
                <button type="button" className={dangerBtn} onClick={() => setConfirmId(r.id)} aria-label="Delete"><Trash2 size={12} /></button>
              </div>
            ))}
            {!rows.length && !busy ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--text-tertiary)]">No selling prices yet.</div>
            ) : null}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={!!confirmId}
        title="Delete this selling price?"
        message="The sales team stops seeing it; the quote default falls back to the item rate."
        confirmLabel="Delete"
        onConfirm={() => { const id = confirmId; setConfirmId(null); if (id) void del(id); }}
        onCancel={() => setConfirmId(null)}
      />

      {chatOpen ? (
        <PriceChat
          kind="selling"
          onClose={() => setChatOpen(false)}
          onApply={async (rows2) => applyChatRows(JSON.stringify(rows2))}
        />
      ) : null}
    </div>
  );
}
