"use client";

// RequestsTab.tsx — the change-request queue between procurement and management.
//
// Procurement runs the Product Line but cannot change a CONCLUDED product's
// definition (or add a product), so it raises a request here; management
// approves or rejects it. A badge on the tab surfaces open requests.
import React, { useCallback, useEffect, useState } from "react";
import { Check, Plus, RefreshCw, X } from "lucide-react";
import { productLineApi } from "@/product-line/api";
import type { KypProduct, PriceRequestRow } from "@/product-line/types";
import { field, ghostBtn, label, panel, primaryBtn } from "../product-line-dashboard/helpers";

const errMsg = (e: unknown) => String((e as any)?.message ?? "request failed");

const STATUS_TONE: Record<string, string> = {
  open: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  approved: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  rejected: "bg-rose-500/15 text-rose-500",
};

export function RequestsTab({ isFull, products }: { isFull: boolean; products: KypProduct[] }) {
  const [rows, setRows] = useState<PriceRequestRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState<"modify_spec" | "new_product">("modify_spec");
  const [productId, setProductId] = useState("");
  const [productName, setProductName] = useState("");
  const [noteText, setNoteText] = useState("");

  const load = useCallback(async () => {
    setBusy(true); setErr(null);
    try { setRows((await productLineApi.requests()).rows); }
    catch (e) { setErr(errMsg(e)); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const submit = async () => {
    if (!noteText.trim()) { setErr("Describe the change you need."); return; }
    setBusy(true); setErr(null);
    try {
      const prod = products.find((p) => p.id === productId);
      await productLineApi.createRequest({
        kind,
        productId: kind === "modify_spec" ? (productId || null) : null,
        productName: kind === "new_product" ? productName : (prod?.label ?? ""),
        note: noteText,
      });
      setCreating(false); setNoteText(""); setProductName(""); setProductId("");
      setToast("Request sent to management."); await load();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const decide = async (id: string, status: "approved" | "rejected") => {
    setBusy(true); setErr(null);
    try { await productLineApi.decideRequest(id, status); await load(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[11px] text-[var(--text-tertiary)]">
          {isFull
            ? "Requests from procurement: approve a spec change or a new product."
            : "Ask management to change a concluded product's spec or add a new product."}
        </p>
        <div className="flex w-full flex-wrap items-center gap-2 md:ml-auto md:w-auto">
          <button type="button" className={ghostBtn} onClick={() => void load()} disabled={busy} aria-label="Refresh"><RefreshCw size={13} /></button>
          <button type="button" className={`${primaryBtn} flex-1 sm:flex-none`} onClick={() => setCreating((v) => !v)}><Plus size={13} /> Raise request</button>
        </div>
      </div>

      {err ? <div className="text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}
      {toast ? <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{toast}</div> : null}

      {creating ? (
        <div className={`${panel} p-3 space-y-2`}>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-full sm:w-44">
              <span className={label}>Kind</span>
              <select className={field} value={kind} onChange={(e) => setKind(e.target.value as any)}>
                <option value="modify_spec">Change a spec</option>
                <option value="new_product">New product</option>
              </select>
            </div>
            {kind === "modify_spec" ? (
              <div className="min-w-0 flex-1 basis-full sm:min-w-56 sm:basis-auto">
                <span className={label}>Product</span>
                <select className={field} value={productId} onChange={(e) => setProductId(e.target.value)}>
                  <option value="">Select a product…</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </div>
            ) : (
              <div className="min-w-0 flex-1 basis-full sm:min-w-56 sm:basis-auto">
                <span className={label}>Proposed product name</span>
                <input className={field} value={productName} onChange={(e) => setProductName(e.target.value)} />
              </div>
            )}
          </div>
          <div>
            <span className={label}>What do you need?</span>
            <textarea className={`${field} h-24`} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Describe the change (specs, reason)…" />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <button type="button" className={`${primaryBtn} w-full sm:w-auto`} disabled={busy} onClick={() => void submit()}>Send to management</button>
            <button type="button" className={`${ghostBtn} w-full sm:w-auto`} onClick={() => { setCreating(false); setErr(null); }}>Cancel</button>
          </div>
        </div>
      ) : null}

      <div className={`${panel} divide-y divide-[var(--border-card)]/60`}>
        {rows.map((r) => (
          <div key={r.id} className="px-4 py-3 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${STATUS_TONE[r.status] ?? ""}`}>{r.status}</span>
              <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{r.kind === "new_product" ? "New product" : "Spec change"}</span>
              <span className="text-[12px] font-bold text-[var(--text-primary)]">{r.productName || r.productId || "—"}</span>
              <span className="text-[10px] text-[var(--text-tertiary)] sm:ml-auto">{r.requestedBy} · {String(r.createdAt ?? "").slice(0, 10)}</span>
            </div>
            <p className="text-[12px] text-[var(--text-secondary)] whitespace-pre-wrap">{r.note}</p>
            {r.decidedAt ? <p className="text-[10px] text-[var(--text-tertiary)]">{r.status} by {r.decidedBy} · {String(r.decidedAt).slice(0, 10)}{r.decisionNote ? ` · ${r.decisionNote}` : ""}</p> : null}
            {isFull && r.status === "open" ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className={`${ghostBtn} flex-1 sm:flex-none`} disabled={busy} onClick={() => void decide(r.id, "approved")}><Check size={12} /> Approve</button>
                <button type="button" className={`${ghostBtn} flex-1 sm:flex-none`} disabled={busy} onClick={() => void decide(r.id, "rejected")}><X size={12} /> Reject</button>
              </div>
            ) : null}
          </div>
        ))}
        {!rows.length && !busy ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--tertiary)] text-[var(--text-tertiary)]">No requests yet.</div>
        ) : null}
      </div>
    </div>
  );
}
