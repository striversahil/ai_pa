"use client";

// quote-template/TotalsSection.tsx — currency, labels, wording and the totals
// text style. The currency is a PRINT choice: stored line amounts never change.
import React from "react";
import { Accordion, Field, SectionIntro, Segmented, ToggleRow } from "./controls";
import TextStyleControl from "./TextStyleControl";
import { CURRENCIES, currencyDef } from "@/core-quote/currency";
import type { SectionProps } from "./builder-types";

export default function TotalsSection({ design, update }: SectionProps) {
  const t = design.totals;
  const def = currencyDef(t.currency);
  const label = (v: string) => `${v} ${def.symbol || ""}`.trim();
  return (
    <div className="space-y-3">
      <SectionIntro title="Total" text="The amount block under the item table: currency, tax slab rows, grand total, quantity and amount in words." />

      <Accordion title="Currency" subtitle={`${def.code} · ${def.name}`} defaultOpen>
        <Field label="Currency" hint="Every amount on the document prints in this currency. Stored quotation amounts are not converted.">
          <select value={t.currency} onChange={(e) => update((d) => { d.totals.currency = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs">
            {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}{c.symbol ? ` (${c.symbol})` : ""}</option>)}
          </select>
        </Field>
        <Field label="Symbol placement">
          <Segmented value={t.currencyBefore ? "before" : "after"} onChange={(v) => update((d) => { d.totals.currencyBefore = v === "before"; })}
            options={[{ value: "before", label: `${label(def.symbol)} before` }, { value: "after", label: `${def.symbol || def.code} after`.trim() }]} />
        </Field>
        <ToggleRow label="Amount in words" description={`${def.locale.startsWith("en-IN") ? "Indian numbering, e.g. " : ""}${def.unit} Three Lakh … Only.`} checked={t.showAmountInWords} onChange={(v) => update((d) => { d.totals.showAmountInWords = v; })} />
      </Accordion>

      <Accordion title="Totals block" subtitle={t.enabled ? "Shown" : "Hidden"} defaultOpen>
        <ToggleRow label="Show totals" checked={t.enabled} onChange={(v) => update((d) => { d.totals.enabled = v; })} />
        <Field label="Sub total label"><input value={t.labels.subTotal} maxLength={40} onChange={(e) => update((d) => { d.totals.labels.subTotal = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <Field label="Tax details label"><input value={t.labels.taxDetails} maxLength={40} onChange={(e) => update((d) => { d.totals.labels.taxDetails = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <Field label="Grand total label"><input value={t.labels.total} maxLength={40} onChange={(e) => update((d) => { d.totals.labels.total = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <ToggleRow label="Total quantity" description="Sum of every line's quantity above the total." checked={t.showTotalQty} onChange={(v) => update((d) => { d.totals.showTotalQty = v; })} />
      </Accordion>

      <Accordion title="Totals text" subtitle={`${design.textStyles.totals.size}pt`}>
        <TextStyleControl value={design.textStyles.totals} onChange={(p) => update((d) => { Object.assign(d.textStyles.totals, p); })} />
      </Accordion>

      <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-3 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
        GST slabs are derived from each item's saved GST %. The calculation mode (extra or included) and default rate live in <b>General → Quotation defaults</b>.
      </div>
    </div>
  );
}
