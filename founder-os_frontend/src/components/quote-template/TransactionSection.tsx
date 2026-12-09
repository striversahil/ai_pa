"use client";

import React from "react";
import { META_FIELDS } from "@/core-quote/types";
import type { MetaField } from "@/core-quote/types";
import { Accordion, Field, SectionIntro, TextInput, ToggleRow } from "./controls";
import TextStyleControl from "./TextStyleControl";
import type { SectionProps } from "./builder-types";

const META_HINTS: Record<MetaField, string> = {
  quoteNo: "QTN number", date: "Issue date", validTill: "Issue + validity", reference: "Enquiry number", salesperson: "Prepared by",
};

export default function TransactionSection({ design, update }: SectionProps) {
  const p = design.parties;
  const m = design.meta;
  return (
    <div className="space-y-3">
      <SectionIntro title="Transaction details" text="The document heading, Bill To / Ship To blocks and the metadata column beside the client." />

      <Accordion title="Document heading" subtitle={m.title || "Untitled"} defaultOpen>
        <Field label="Title"><TextInput value={m.title} maxLength={40} onChange={(e) => update((d) => { d.meta.title = e.target.value; })} /></Field>
        <Field label="Subject" hint="Optional one-line subject under the title."><TextInput value={m.subject} maxLength={200} onChange={(e) => update((d) => { d.meta.subject = e.target.value; })} /></Field>
        <Field label="Description" hint="Optional note under the subject — up to 500 characters.">
          <textarea value={m.description} maxLength={500} rows={3} onChange={(e) => update((d) => { d.meta.description = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]" />
        </Field>
        <ToggleRow label="Show metadata column" description="QTN no., date, validity and salesperson beside the parties." checked={m.showMeta} onChange={(v) => update((d) => { d.meta.showMeta = v; })} />
      </Accordion>

      <Accordion title="Heading text" subtitle={`${design.textStyles.title.size}pt`}>
        <TextStyleControl value={design.textStyles.title} onChange={(p) => update((d) => { Object.assign(d.textStyles.title, p); })} />
      </Accordion>

      <Accordion title="Metadata text" subtitle={`${design.textStyles.meta.size}pt`}>
        <TextStyleControl value={design.textStyles.meta} onChange={(p) => update((d) => { Object.assign(d.textStyles.meta, p); })} />
      </Accordion>

      <Accordion title="Parties" subtitle={[p.showBillTo ? p.billToLabel : "", p.showShipTo ? p.shipToLabel : ""].filter(Boolean).join(" · ") || "Both hidden"} defaultOpen>
        <ToggleRow label="Bill To block" checked={p.showBillTo} onChange={(v) => update((d) => { d.parties.showBillTo = v; })} />
        <Field label="Bill To label"><TextInput value={p.billToLabel} maxLength={40} onChange={(e) => update((d) => { d.parties.billToLabel = e.target.value; })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          {([["contact", "Contact name"], ["phone", "Phone"], ["email", "Email"], ["address", "Ship address"] ] as const).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]"><input type="checkbox" checked={p.fields[k]} onChange={(e) => update((d) => { d.parties.fields[k] = e.target.checked; })} />{label}</label>
          ))}
        </div>
        <div className="h-px bg-[var(--border-card)]" />
        <ToggleRow label="Ship To block" description="Uses the quotation's shipping address." checked={p.showShipTo} onChange={(v) => update((d) => { d.parties.showShipTo = v; })} />
        <Field label="Ship To label"><TextInput value={p.shipToLabel} maxLength={40} onChange={(e) => update((d) => { d.parties.shipToLabel = e.target.value; })} /></Field>
      </Accordion>

      <Accordion title="Parties text" subtitle={`${design.textStyles.parties.size}pt`}>
        <TextStyleControl value={design.textStyles.parties} onChange={(p2) => update((d) => { Object.assign(d.textStyles.parties, p2); })} />
      </Accordion>

      <Accordion title="Metadata" subtitle={`${META_FIELDS.filter((k) => m.meta[k]).length} of ${META_FIELDS.length} shown`}>
        {META_FIELDS.map((key) => (
          <div key={key} className="rounded-lg border border-[var(--border-card)] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0"><div className="text-[11px] font-bold text-[var(--text-primary)]">{key}</div><div className="text-[10px] text-[var(--text-tertiary)]">{META_HINTS[key]}</div></div>
              <input type="checkbox" checked={m.meta[key]} onChange={(e) => update((d) => { d.meta.meta[key] = e.target.checked; })} />
            </div>
            <input value={m.labels[key]} maxLength={40} onChange={(e) => update((d) => { d.meta.labels[key] = e.target.value; })} className="mt-2 w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[11px]" aria-label={`${key} label`} />
          </div>
        ))}
      </Accordion>
    </div>
  );
}