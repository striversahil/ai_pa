"use client";

// QuoteItemEditor — per-item edits of a quotation (pre-filled from the
// management final price; rate-available lines start blank for the agent's own
// price). Template + columns are fixed by the sales head; only lines change.
// Live preview math = core-quote/document.ts#computeLine (mirror of the server).
import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { computeLine, computeTotals, money } from "@/core-quote/document";
import type { CoreQuoteItem, GstMode, QuoteColumnLabels } from "@/core-quote/types";

const INPUT = "w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo";
const SOURCE_LABEL: Record<string, string> = { management: "Mgmt price", "rate-available": "Your price", manual: "Typed" };

export function priceLines(items: CoreQuoteItem[], mode: GstMode): CoreQuoteItem[] {
  return items.map((it, i) => ({ ...it, no: i + 1, ...computeLine(it, mode) }));
}

export default function QuoteItemEditor({
  items, onChange, labels, gstMode, defaultGst, showSummary = true,
}: {
  items: CoreQuoteItem[];
  onChange: (next: CoreQuoteItem[]) => void;
  labels: QuoteColumnLabels;
  gstMode: GstMode;
  defaultGst: number;
  /** The totals row beside Add item (hidden when the host owns the footer). */
  showSummary?: boolean;
}) {
  const set = (i: number, patch: Partial<CoreQuoteItem>) => onChange(priceLines(items.map((it, j) => (j === i ? { ...it, ...patch } : it)), gstMode));
  const remove = (i: number) => onChange(priceLines(items.filter((_, j) => j !== i), gstMode));
  const add = () => onChange(priceLines([...items, { no: 0, itemIndex: -1, name: "", description: "", qty: 1, unit: "", rate: 0, discountPct: 0, gstPct: defaultGst, gstAmount: 0, amount: 0, rateSource: "manual" }], gstMode));
  const totals = computeTotals(items);
  const n = (v: string) => (v === "" ? 0 : Number(v));

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-xl border border-[var(--border-card)]">
        <table className="w-full min-w-[760px] text-xs">
          <thead className="bg-[var(--bg-input)] text-left text-[11px] text-[var(--text-secondary)]">
            <tr>
              <th className="px-2 py-1.5">{labels.no}</th>
              <th className="px-2 py-1.5">{labels.name}</th>
              <th className="w-24 px-2 py-1.5">{labels.rate}</th>
              <th className="w-16 px-2 py-1.5" title="Customer discount on the list rate (Management's offer, editable before the client answers)">Disc %</th>
              <th className="w-20 px-2 py-1.5">{labels.qty}</th>
              <th className="w-16 px-2 py-1.5">Unit</th>
              <th className="w-16 px-2 py-1.5">{labels.gst} %</th>
              <th className="w-24 px-2 py-1.5 text-right">{labels.amount}</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i} className="border-t border-[var(--border-card)] align-top">
                <td className="px-2 py-1.5 text-[var(--text-tertiary)]">{i + 1}</td>
                <td className="space-y-1 px-2 py-1.5">
                  <input className={INPUT} value={it.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Item name" />
                  <textarea className={INPUT} rows={1} value={it.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="Spec / description" />
                  <Badge tone={it.rateSource === "management" ? "success" : it.rateSource === "rate-available" ? "warning" : "neutral"}>{SOURCE_LABEL[it.rateSource]}</Badge>
                </td>
                <td className="px-2 py-1.5"><input type="number" min={0} step="0.01" className={`${INPUT} ${it.rate <= 0 ? "border-[var(--color-warning)]" : ""}`} value={it.rate || ""} onChange={(e) => set(i, { rate: n(e.target.value) })} placeholder={it.rateSource === "rate-available" ? "Your rate" : undefined} /></td>
                <td className="px-2 py-1.5"><input type="number" min={0} max={100} step="0.01" title="Discount off the list rate" className={INPUT} value={it.discountPct || ""} onChange={(e) => set(i, { discountPct: Math.min(100, Math.max(0, n(e.target.value))) })} placeholder="0" /></td>
                <td className="px-2 py-1.5"><input type="number" min={0} step="any" className={INPUT} value={it.qty || ""} onChange={(e) => set(i, { qty: n(e.target.value) })} /></td>
                <td className="px-2 py-1.5"><input className={INPUT} value={it.unit} onChange={(e) => set(i, { unit: e.target.value })} /></td>
                <td className="px-2 py-1.5"><input type="number" min={0} max={100} step="0.01" className={INPUT} value={it.gstPct} onChange={(e) => set(i, { gstPct: n(e.target.value) })} /></td>
                <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-primary)]">{money(it.amount)}</td>
                <td className="px-1 py-1.5">
                  <button type="button" onClick={() => remove(i)} className="rounded p-1 text-[var(--text-tertiary)] hover:text-[var(--color-danger)]" aria-label={`Remove item ${i + 1}`}><Trash2 size={13} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={add}>Add item</Button>
        {showSummary ? (
          <p className="ml-auto text-xs text-[var(--text-secondary)]">
            Sub total <span className="font-semibold tabular-nums">{money(totals.subTotal)}</span> · GST <span className="font-semibold tabular-nums">{money(totals.gstTotal)}</span> · Total <span className="font-bold tabular-nums text-[var(--text-primary)]">{money(totals.total)}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
