"use client";

import React from "react";
import { Accordion, Field, SectionIntro, Segmented, ToggleRow } from "./controls";
import type { SectionProps } from "./builder-types";

export default function TotalsSection({ design, update }: SectionProps) {
  const t = design.totals;
  return (
    <div className="space-y-3">
      <SectionIntro title="Total" text="The amount block under the item table: tax slab rows, grand total, quantity and amount in words." />

      <Accordion title="Totals block" subtitle={t.enabled ? "Shown" : "Hidden"} defaultOpen>
        <ToggleRow label="Show totals" checked={t.enabled} onChange={(v) => update((d) => { d.totals.enabled = v; })} />
        <Field label="Sub total label"><input value={t.labels.subTotal} maxLength={40} onChange={(e) => update((d) => { d.totals.labels.subTotal = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <Field label="Tax details label"><input value={t.labels.taxDetails} maxLength={40} onChange={(e) => update((d) => { d.totals.labels.taxDetails = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <Field label="Grand total label"><input value={t.labels.total} maxLength={40} onChange={(e) => update((d) => { d.totals.labels.total = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <Field label="Currency placement"><Segmented value={t.currencyBefore ? "before" : "after"} onChange={(v) => update((d) => { d.totals.currencyBefore = v === "before"; })} options={[{ value: "before", label: "₹ before amount" }, { value: "after", label: "₹ after amount" }]} /></Field>
        <ToggleRow label="Amount in words" description="Indian numbering, e.g. Rupees Three Lakh … Only." checked={t.showAmountInWords} onChange={(v) => update((d) => { d.totals.showAmountInWords = v; })} />
        <ToggleRow label="Total quantity" description="Sum of every line's quantity above the total." checked={t.showTotalQty} onChange={(v) => update((d) => { d.totals.showTotalQty = v; })} />
      </Accordion>

      <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-3 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
        GST slabs are derived from each item's saved GST %. The calculation mode (extra or included) and default rate live in <b>General → Quotation defaults</b>.
      </div>
    </div>
  );
}