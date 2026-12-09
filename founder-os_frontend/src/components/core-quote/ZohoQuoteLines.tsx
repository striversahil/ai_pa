"use client";

// ZohoQuoteLines — the items of a Zoho-sent estimate, READ-ONLY (Sales →
// Quotation, 2026-12-09). Zoho stays the owner of these quotes: the lines come
// from EstimateDetail (synced by the zoho-sent runner) and nothing here edits
// them. Guard core-quote-zoho-readonly.
import React, { useCallback } from "react";
import { Lock } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { money } from "@/core-quote/document";
import { fetchZohoLines } from "@/core-quote/api";

export default function ZohoQuoteLines({ estimateId }: { estimateId: string }) {
  const q = useLiveQuery(useCallback(() => fetchZohoLines(estimateId), [estimateId]), { events: ["estimates"], deps: [estimateId] });
  const detail = q.data?.detail ?? null;

  return (
    <section className="rounded-xl border border-[var(--border-card)] p-3">
      <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">
        <Lock size={11} /> Zoho quotation items · read-only
      </h4>
      {q.loading && !q.data ? (
        <p className="text-[11px] text-[var(--text-tertiary)]">Loading items…</p>
      ) : !detail || detail.items.length === 0 ? (
        <p className="text-[11px] text-[var(--text-tertiary)]">Items not synced from Zoho yet — the sync fetches them within 15 minutes in office hours.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">
                <th className="py-1 pr-2">#</th>
                <th className="py-1 pr-2">Item</th>
                <th className="py-1 pr-2 text-right">Rate</th>
                <th className="py-1 pr-2 text-right">Qty</th>
                <th className="py-1 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {detail.items.map((it, i) => (
                <tr key={`${i}-${it.name}`} className="border-t border-[var(--border-card)] align-top">
                  <td className="py-1.5 pr-2 tabular-nums text-[var(--text-tertiary)]">{i + 1}</td>
                  <td className="py-1.5 pr-2 text-[var(--text-primary)]">
                    {it.name}
                    {it.description ? <p className="text-[11px] text-[var(--text-tertiary)]">{it.description}</p> : null}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{money(Number(it.rate) || 0)}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{it.qty}{it.unit ? ` ${it.unit}` : ""}</td>
                  <td className="py-1.5 text-right tabular-nums font-semibold">{money(Number(it.amount) || 0)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-[var(--border-card)] font-bold">
                <td colSpan={4} className="py-1.5 pr-2 text-right">Total {detail.currency ? `(${detail.currency})` : ""}</td>
                <td className="py-1.5 text-right tabular-nums">{money(Number(detail.total) || 0)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
