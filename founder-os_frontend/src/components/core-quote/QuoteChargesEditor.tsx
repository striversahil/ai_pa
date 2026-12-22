"use client";

// QuoteChargesEditor — Discounts, Packaging & Forwarding and Round-off.
//
// The SAME block prices a quotation and a sales order (the SO inherited the
// quote's charges, mig 0269/0271), so it lives once and both "Edit Details"
// editors compose it. Every figure is the live `computeTotals` preview — the
// one the printed document uses.
import React from "react";
import { money } from "@/core-quote/document";
import type { ChargesDraft } from "@/core-quote/charges";

const INPUT = "w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo";
const LABEL = "text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]";

export interface ChargesPreview {
  subTotal: number;
  gstTotal: number;
  total: number;
  txDiscount: number;
  shippingBase: number;
  shippingGst: number;
  roundOff: number;
  txDiscountMode: string;
}

export default function QuoteChargesEditor({
  charges, onChange, live, autoRound, disabled = false,
}: {
  charges: ChargesDraft;
  onChange: (next: ChargesDraft) => void;
  /** Live totals from computeTotals(items, charges). */
  live: ChargesPreview;
  /** Signed difference to the nearest rupee ("Auto" button). */
  autoRound: number;
  /** Floor lock: something on the order already dispatched. */
  disabled?: boolean;
}) {
  const set = (patch: Partial<ChargesDraft>) => onChange({ ...charges, ...patch });
  const lock = disabled ? "disabled:opacity-60" : "";
  return (
    <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className={LABEL}>Discounts, Packaging &amp; Forwarding &amp; Round-off</h4>
        {disabled ? (
          <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
            Locked — something on this order is already dispatched
          </span>
        ) : null}
      </div>
      <div className="grid gap-2 md:grid-cols-3">
        <label className="block">
          <span className={LABEL}>Transaction discount</span>
          <div className="flex gap-1">
            <select className={INPUT} value={charges.kind} disabled={disabled} onChange={(e) => set({ kind: e.target.value })}>
              <option value="pct">%</option>
              <option value="amount">₹</option>
            </select>
            <input type="number" min={0} step="0.01" className={`${INPUT} ${lock}`} disabled={disabled} value={charges.value} onChange={(e) => set({ value: e.target.value })} placeholder="0" />
          </div>
        </label>
        <label className="block">
          <span className={LABEL}>Applied</span>
          <select className={INPUT} value={charges.mode} disabled={disabled} onChange={(e) => set({ mode: e.target.value })}>
            <option value="before_tax">Before tax</option>
            <option value="after_tax">After tax</option>
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Packaging &amp; Forwarding (₹)</span>
          <input type="number" min={0} step="0.01" className={`${INPUT} ${lock}`} disabled={disabled} value={charges.shipping} onChange={(e) => set({ shipping: e.target.value })} placeholder="0" />
        </label>
        <label className="block">
          <span className={LABEL}>Packaging &amp; Forwarding GST %</span>
          <input type="number" min={0} max={100} step="0.01" className={`${INPUT} ${lock}`} disabled={disabled} value={charges.shippingGst} onChange={(e) => set({ shippingGst: e.target.value })} />
        </label>
        <label className="block">
          <span className={LABEL}>Round off (₹, signed)</span>
          <div className="flex flex-wrap gap-1">
            <input type="number" step="0.01" className={`${INPUT} ${lock} min-w-0 flex-1`} disabled={disabled} value={charges.roundOff} onChange={(e) => set({ roundOff: e.target.value })} placeholder="0" />
            <button
              type="button"
              disabled={disabled}
              onClick={() => set({ roundOff: String(autoRound) })}
              className="shrink-0 rounded-md border border-[var(--border-card)] px-2 py-1 text-[10px] font-bold hover:bg-[var(--bg-input)] disabled:opacity-50"
              title="Round the total to the nearest rupee"
            >
              Auto ({autoRound >= 0 ? "+" : ""}{autoRound.toFixed(2)})
            </button>
          </div>
        </label>
      </div>
      <div className="flex flex-wrap gap-3 border-t border-[var(--border-card)] pt-2 text-xs text-[var(--text-secondary)]">
        <span>Sub total <b className="tabular-nums text-[var(--text-primary)]">{money(live.subTotal - live.shippingBase + (live.txDiscountMode === "before_tax" ? live.txDiscount : 0))}</b></span>
        {live.txDiscount > 0 ? <span>Tx discount <b className="tabular-nums">− {money(live.txDiscount)}</b></span> : null}
        {live.shippingBase > 0 ? <span>Packaging &amp; Forwarding <b className="tabular-nums">{money(live.shippingBase)}</b> (+GST {money(live.shippingGst)})</span> : null}
        <span>GST <b className="tabular-nums text-[var(--text-primary)]">{money(live.gstTotal)}</b></span>
        {live.roundOff !== 0 ? <span>Round off <b className="tabular-nums">{live.roundOff > 0 ? "+" : "−"} {money(Math.abs(live.roundOff))}</b></span> : null}
        <span className="w-full sm:ml-auto sm:w-auto">Total <b className="text-sm tabular-nums text-[var(--text-primary)]">{money(live.total)}</b></span>
      </div>
    </section>
  );
}