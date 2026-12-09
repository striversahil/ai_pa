"use client";

// Labels mode is the quick "what does the client read?" surface. Layout mode
// keeps the full controls; both edit the same nested design, so a label typed
// here is immediately used by the shared renderer.
import React from "react";
import { META_FIELDS, TOTAL_FIELDS } from "@/core-quote/types";
import type { MetaField, QuoteTemplateDesign, TotalField } from "@/core-quote/types";
import { Field, SectionIntro } from "./controls";
import type { BuilderTab, UpdateDesign } from "./builder-types";

const META_LABELS: Record<MetaField, string> = { quoteNo: "QTN no.", date: "Date", validTill: "Valid till", reference: "Reference", salesperson: "Salesperson" };
const TOTAL_LABELS: Record<TotalField, string> = { subTotal: "Sub total", taxDetails: "Tax details", total: "Grand total" };

function Row({ label, value, max, onChange }: { label: string; value: string; max: number; onChange: (v: string) => void }) {
  return <Field label={label}><input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>;
}

const NO_LABELS: Partial<Record<BuilderTab, string>> = {
  general: "Paper, typography and the watermark are layout controls — there are no client-facing labels here.",
  header: "Header & footer text lives in the band and company blocks. Switch to Layout to edit it.",
};

export default function LabelsPanel({ tab, design, update }: { tab: BuilderTab; design: QuoteTemplateDesign; update: UpdateDesign }) {
  const note = NO_LABELS[tab];
  if (note) return <div className="space-y-3"><SectionIntro title="Labels" text="The words printed around the data, not the data itself." /><div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-3 text-[11px] leading-relaxed text-[var(--text-tertiary)]">{note}</div></div>;
  return (
    <div className="space-y-3">
      <SectionIntro title="Labels" text="The headings and field names your client reads. Layout mode owns spacing, colours and visibility." />
      {tab === "transaction" ? (
        <>
          <div className="space-y-2 rounded-lg border border-[var(--border-card)] p-3">
            <Row label="Document title" value={design.meta.title} max={40} onChange={(v) => update((d) => { d.meta.title = v; })} />
            <Row label="Bill To label" value={design.parties.billToLabel} max={40} onChange={(v) => update((d) => { d.parties.billToLabel = v; })} />
            <Row label="Ship To label" value={design.parties.shipToLabel} max={40} onChange={(v) => update((d) => { d.parties.shipToLabel = v; })} />
          </div>
          <div className="space-y-2 rounded-lg border border-[var(--border-card)] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Metadata column</div>
            {META_FIELDS.map((k) => <Row key={k} label={META_LABELS[k]} value={design.meta.labels[k]} max={40} onChange={(v) => update((d) => { d.meta.labels[k] = v; })} />)}
          </div>
        </>
      ) : null}
      {tab === "table" ? (
        <div className="space-y-2 rounded-lg border border-[var(--border-card)] p-3">
          {design.table.columns.map((c) => <Row key={c.key} label={c.key === "name" ? "Item name" : c.key === "no" ? "Items no." : c.key.toUpperCase()} value={c.label} max={40} onChange={(v) => update((d) => { const col = d.table.columns.find((x) => x.key === c.key); if (col) col.label = v; })} />)}
        </div>
      ) : null}
      {tab === "totals" ? (
        <div className="space-y-2 rounded-lg border border-[var(--border-card)] p-3">
          {TOTAL_FIELDS.map((k) => <Row key={k} label={TOTAL_LABELS[k]} value={design.totals.labels[k]} max={40} onChange={(v) => update((d) => { d.totals.labels[k] = v; })} />)}
        </div>
      ) : null}
      {tab === "other" ? (
        <div className="space-y-2 rounded-lg border border-[var(--border-card)] p-3">
          {((["notes", "bank", "terms", "signature"] as const)).map((k) => <Row key={k} label={`${k} heading`} value={design.other[k].label} max={60} onChange={(v) => update((d) => { d.other[k].label = v; })} />)}
        </div>
      ) : null}
    </div>
  );
}