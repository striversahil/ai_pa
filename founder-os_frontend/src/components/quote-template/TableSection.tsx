"use client";

import React, { useState } from "react";
import { Settings2 } from "lucide-react";
import type { TableColumnKey } from "@/core-quote/types";
import { Accordion, ColorInput, Field, NumberInput, SectionIntro, ToggleRow } from "./controls";
import type { SectionProps } from "./builder-types";

const COLUMN_NAMES: Record<TableColumnKey, string> = { no: "Items No.", name: "Item Name", qty: "Qty", rate: "Rate", gst: "GST", amount: "Amount" };

export default function TableSection({ design, update }: SectionProps) {
  const t = design.table;
  const [qtyOpen, setQtyOpen] = useState(false);
  const total = t.columns.reduce((s, c) => s + c.width, 0);
  const visible = t.columns.filter((c) => c.visible).length;
  const setCol = (key: TableColumnKey, patch: Partial<(typeof t.columns)[number]>) => update((d) => {
    const col = d.table.columns.find((c) => c.key === key);
    if (col) Object.assign(col, patch);
  });
  const normalise = () => update((d) => {
    const sum = d.table.columns.reduce((s, c) => s + c.width, 0) || 1;
    let left = 100;
    d.table.columns.forEach((c, i) => {
      c.width = i === d.table.columns.length - 1 ? left : Math.round((c.width / sum) * 1000) / 10;
      left = Math.round((left - c.width) * 10) / 10;
    });
  });
  return (
    <div className="space-y-3">
      <SectionIntro title="Table" text="Choose which columns print, give them your own labels and set the row spacing." />

      <Accordion title="Columns" subtitle={`${visible} visible · ${total.toFixed(1)}% width`} defaultOpen>
        <div className="space-y-2">
          {t.columns.map((c) => (
            <div key={c.key} className={`rounded-lg border border-[var(--border-card)] p-2 ${c.visible ? "" : "opacity-60"}`}>
              <div className="flex items-center gap-2">
                <input type="checkbox" checked={c.visible} disabled={c.visible && visible <= 1} onChange={(e) => setCol(c.key, { visible: e.target.checked })} aria-label={`Show ${c.label}`} />
                <span className="w-16 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{COLUMN_NAMES[c.key]}</span>
                <input value={c.label} maxLength={40} onChange={(e) => setCol(c.key, { label: e.target.value })} className="min-w-0 flex-1 rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[11px]" aria-label={`${COLUMN_NAMES[c.key]} label`} />
                <div className="flex w-[72px] items-center rounded-md border border-[var(--border-card)] bg-[var(--bg-input)]">
                  <input type="number" min={4} max={60} step={0.5} value={c.width} onChange={(e) => setCol(c.key, { width: Number(e.target.value) })} className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-[10px]" aria-label={`${COLUMN_NAMES[c.key]} width`} />
                  <span className="pr-1.5 text-[9px] text-[var(--text-tertiary)]">%</span>
                </div>
                {c.key === "qty" ? <button type="button" onClick={() => setQtyOpen((v) => !v)} className="rounded p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" aria-label="Qty settings"><Settings2 size={13} /></button> : null}
              </div>
              {c.key === "qty" && qtyOpen ? (
                <div className="mt-2 grid grid-cols-2 gap-2 rounded-md bg-[var(--bg-input)] p-2">
                  <Field label="Quantity decimals"><NumberInput value={t.qtyDecimals} min={0} max={3} step={1} onChange={(v) => update((d) => { d.table.qtyDecimals = v; })} /></Field>
                  <label className="flex items-end gap-2 pb-1 text-[10px] text-[var(--text-secondary)]"><input type="checkbox" checked={t.showUnit} onChange={(e) => update((d) => { d.table.showUnit = e.target.checked; })} />Show unit</label>
                </div>
              ) : null}
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[10px] font-semibold ${Math.abs(total - 100) > 0.2 ? "text-amber-600" : "text-[var(--text-tertiary)]"}`}>Total width {total.toFixed(1)}% {Math.abs(total - 100) > 0.2 ? "· aim for 100%" : ""}</span>
          <button type="button" onClick={normalise} className="rounded-md border border-[var(--border-card)] px-2 py-1 text-[10px] font-semibold text-[var(--text-secondary)]">Normalise</button>
        </div>
        <div className="space-y-1 rounded-md border border-dashed border-[var(--border-card)] p-2 opacity-60">
          <label className="flex items-center gap-2 text-[10px] font-semibold text-[var(--text-secondary)]"><input type="checkbox" disabled />HSN / SAC below description</label>
          <label className="flex items-center gap-2 text-[10px] font-semibold text-[var(--text-secondary)]"><input type="checkbox" disabled />Custom item fields</label>
          <label className="flex items-center gap-2 text-[10px] font-semibold text-[var(--text-secondary)]"><input type="checkbox" disabled />Line discount column</label>
        </div>
        <p className="rounded-md bg-amber-500/10 px-2 py-1.5 text-[10px] leading-snug text-amber-700 dark:text-amber-300">HSN/SAC, line discounts and custom fields are not stored on app quotations yet — those controls unlock when the quotation data model carries them. HSN can be added to the item description today.</p>
      </Accordion>

      <Accordion title="Item rows" subtitle={t.showDescription ? "Name + description" : "Name only"} defaultOpen>
        <ToggleRow label="Description below item name" description="Nests the saved line description under the item, in a smaller grey face." checked={t.showDescription} onChange={(v) => update((d) => { d.table.showDescription = v; })} />
        <ToggleRow label="Show unit with quantity" checked={t.showUnit} onChange={(v) => update((d) => { d.table.showUnit = v; })} />
        <div className="grid grid-cols-2 gap-2">
          <Field label="Table font"><NumberInput value={t.fontSize} min={6} max={13} step={0.5} suffix="pt" onChange={(v) => update((d) => { d.table.fontSize = v; })} /></Field>
          <Field label="Cell padding"><NumberInput value={t.padding} min={0.3} max={4} step={0.1} suffix="mm" onChange={(v) => update((d) => { d.table.padding = v; })} /></Field>
        </div>
      </Accordion>

      <Accordion title="Table colours">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Header fill"><ColorInput value={t.headerFill} onChange={(v) => update((d) => { d.table.headerFill = v; })} /></Field>
          <Field label="Header text"><ColorInput value={t.headerText} onChange={(v) => update((d) => { d.table.headerText = v; })} /></Field>
        </div>
        <Field label="Row borders"><ColorInput value={t.borderColor} onChange={(v) => update((d) => { d.table.borderColor = v; })} /></Field>
        <ToggleRow label="Zebra stripes" description="Very light fill on alternate rows." checked={t.zebra} onChange={(v) => update((d) => { d.table.zebra = v; })} />
      </Accordion>
    </div>
  );
}