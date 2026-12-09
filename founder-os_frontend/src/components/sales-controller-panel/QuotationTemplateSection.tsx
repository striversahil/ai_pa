"use client";

// Sales Controller → Quotation template (2026-12-09). ONE template for every
// quotation: company block, column labels, default GST % and how GST is
// calculated, validity, terms, bank details, footer. The sales head edits it
// here; agents inherit it and may only edit individual items. Stored in
// Setting `core_quote:template` (modules/core-quote/admin.ts).
import { useCallback, useEffect, useState } from "react";
import { fetchTemplate, saveTemplate } from "@/core-quote/api";
import type { QuoteColumnLabels, QuoteTemplate } from "@/core-quote/types";

const INPUT = "w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950";
const BTN_DARK = "text-sm font-bold rounded-lg px-4 py-2 disabled:opacity-50 bg-zinc-800 dark:bg-zinc-200 text-white dark:text-zinc-900 hover:bg-zinc-700 dark:hover:bg-zinc-300";
const LABEL_KEYS: Array<[keyof QuoteColumnLabels, string]> = [["no", "Items No."], ["name", "Item Name"], ["rate", "Rate"], ["qty", "Qty"], ["gst", "GST"], ["amount", "Amount"]];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">{label}</span>
      {children}
    </label>
  );
}

export function QuotationTemplateSection() {
  const [tpl, setTpl] = useState<QuoteTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setTpl((await fetchTemplate()).template); setError(null); }
    catch (e: any) { setError(e?.message ?? "Could not load the quotation template"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const set = <K extends keyof QuoteTemplate>(k: K, v: QuoteTemplate[K]) => setTpl((t) => (t ? { ...t, [k]: v } : t));
  const setLabel = (k: keyof QuoteColumnLabels, v: string) => setTpl((t) => (t ? { ...t, columnLabels: { ...t.columnLabels, [k]: v } } : t));

  const save = async () => {
    if (!tpl) return;
    setBusy(true); setNote(null);
    try { setTpl((await saveTemplate(tpl)).template); setNote("Template saved — every new quotation and PDF uses it."); setError(null); }
    catch (e: any) { setError(e?.message ?? "Could not save the template"); }
    finally { setBusy(false); }
  };

  return (
    <section className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <h3 className="mb-1 text-lg font-bold">🧾 Quotation template</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">One template for every quotation. Agents inherit it and can only change the items on their own quotation.</p>
      </div>
      {error && <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-600 dark:text-rose-300">{error}</p>}
      {note && !error && <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-600 dark:text-emerald-300">{note}</p>}
      {!tpl && !error && <p className="text-xs text-zinc-500">Loading template…</p>}
      {tpl && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Company name"><input className={INPUT} value={tpl.companyName} onChange={(e) => set("companyName", e.target.value)} /></Field>
            <Field label="Document title"><input className={INPUT} value={tpl.title} onChange={(e) => set("title", e.target.value)} /></Field>
            <Field label="GSTIN"><input className={INPUT} value={tpl.gstin} onChange={(e) => set("gstin", e.target.value)} /></Field>
            <Field label="Logo URL"><input className={INPUT} value={tpl.logoUrl} onChange={(e) => set("logoUrl", e.target.value)} /></Field>
          </div>
          <Field label="Company address block"><textarea rows={3} className={INPUT} value={tpl.companyBlock} onChange={(e) => set("companyBlock", e.target.value)} /></Field>

          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Column labels</p>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {LABEL_KEYS.map(([k, hint]) => (
                <input key={k} className={INPUT} placeholder={hint} value={tpl.columnLabels[k]} onChange={(e) => setLabel(k, e.target.value)} />
              ))}
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Default GST %">
              <input type="number" min={0} max={100} step="0.01" className={INPUT} value={tpl.defaultGstPct} onChange={(e) => set("defaultGstPct", Number(e.target.value))} />
            </Field>
            <Field label="GST calculation">
              <select className={INPUT} value={tpl.gstMode} onChange={(e) => set("gstMode", e.target.value as QuoteTemplate["gstMode"])}>
                <option value="exclusive">Rate excludes GST (GST added on top)</option>
                <option value="inclusive">Rate includes GST (GST carved out)</option>
              </select>
            </Field>
            <Field label="Valid for (days)">
              <input type="number" min={1} max={365} className={INPUT} value={tpl.validityDays} onChange={(e) => set("validityDays", Number(e.target.value))} />
            </Field>
          </div>

          <Field label="Terms & conditions (one per line)"><textarea rows={5} className={INPUT} value={tpl.terms} onChange={(e) => set("terms", e.target.value)} /></Field>
          <Field label="Bank details"><textarea rows={3} className={INPUT} value={tpl.bankDetails} onChange={(e) => set("bankDetails", e.target.value)} /></Field>
          <Field label="Footer"><input className={INPUT} value={tpl.footer} onChange={(e) => set("footer", e.target.value)} /></Field>

          <div className="flex items-center gap-3">
            {tpl.updatedAt ? <p className="text-[11px] text-zinc-500">Last saved {new Date(tpl.updatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}{tpl.updatedBy ? ` by ${tpl.updatedBy}` : ""}</p> : null}
            <button type="button" className={`${BTN_DARK} ml-auto`} disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save template"}</button>
          </div>
        </div>
      )}
    </section>
  );
}
