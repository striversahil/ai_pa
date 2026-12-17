"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronUp, Plus, Settings2, Trash2 } from "lucide-react";
import type { TableColumnKey } from "@/core-quote/types";
import type { TemplateColumn } from "@/core-quote/types";
import { MAX_CUSTOM_COLUMNS, MAX_TABLE_COLUMNS } from "@/core-quote/template";
import { Accordion, ColorInput, Field, NumberInput, SectionIntro, ToggleRow } from "./controls";
import type { SectionProps } from "./builder-types";

const COLUMN_NAMES: Record<TableColumnKey, string> = { no: "Items No.", name: "Item Name", qty: "Qty", rate: "Rate", gst: "GST", amount: "Amount" };

/** The computed columns a template can print without a new quote field: every
 *  one is derived from what the line already stores (rate × qty + discount). */
const COMPUTED: Array<{ compute: NonNullable<TemplateColumn["compute"]>; label: string; hint: string }> = [
  { compute: "discountPct", label: "Discount %", hint: "Per-line discount percentage" },
  { compute: "discountAmount", label: "Discount amount", hint: "₹ value of the line discount" },
  { compute: "gross", label: "Amount before discount", hint: "Qty × rate before the discount" },
];

const colId = (c: TemplateColumn): string => c.key || c.compute || `custom:${c.label}`;
const kindLabel = (c: TemplateColumn): string => (c.key ? COLUMN_NAMES[c.key] : c.compute ? (COMPUTED.find((x) => x.compute === c.compute)?.label ?? "Computed") : "Custom");

export default function TableSection({ design, update }: SectionProps) {
  const t = design.table;
  const [qtyOpen, setQtyOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const total = t.columns.reduce((s, c) => s + c.width, 0);
  const visible = t.columns.filter((c) => c.visible).length;
  const setCol = (id: string, patch: Partial<TemplateColumn>) => update((d) => {
    const col = d.table.columns.find((c) => colId(c) === id);
    if (col) Object.assign(col, patch);
  });
  const move = (id: string, dir: -1 | 1) => update((d) => {
    const i = d.table.columns.findIndex((c) => colId(c) === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= d.table.columns.length) return;
    const [row] = d.table.columns.splice(i, 1);
    d.table.columns.splice(j, 0, row);
  });
  const remove = (id: string) => update((d) => {
    const i = d.table.columns.findIndex((c) => colId(c) === id);
    if (i >= 0 && !d.table.columns[i].key) d.table.columns.splice(i, 1);
  });
  const add = (patch: Pick<TemplateColumn, "key" | "compute" | "label" | "width" | "align">) => update((d) => {
    if (d.table.columns.length >= MAX_TABLE_COLUMNS) return;
    // Every new column (computed or free text) sits just before Amount, so a
    // discount reads next to the money it explains.
    const at = d.table.columns.findIndex((c) => c.key === "amount");
    d.table.columns.splice(at >= 0 ? at : d.table.columns.length, 0, { ...patch, visible: true });
  });
  const customCount = t.columns.filter((c) => !c.key && !c.compute).length;
  const canAddComputed = (c: string) => t.columns.length < MAX_TABLE_COLUMNS && !t.columns.some((x) => x.compute === c);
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
      <SectionIntro title="Table" text="Choose which columns print, add your own (discount, a free heading), and set the row spacing." />

      <Accordion title="Columns" subtitle={`${visible} visible · ${total.toFixed(1)}% width`} defaultOpen>
        <div className="space-y-2">
          {t.columns.map((c, i) => (
            <div key={colId(c)} className={`rounded-lg border border-[var(--border-card)] p-2 ${c.visible ? "" : "opacity-60"}`}>
              <div className="flex items-center gap-2">
                <input type="checkbox" checked={c.visible} disabled={c.visible && visible <= 1} onChange={(e) => setCol(colId(c), { visible: e.target.checked })} aria-label={`Show ${c.label || COLUMN_NAMES[c.key as TableColumnKey] || "column"}`} />
                <span className="w-16 shrink-0 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]" title={kindLabel(c)}>{kindLabel(c).slice(0, 9)}</span>
                <input value={c.label} maxLength={40} placeholder={c.key ? COLUMN_NAMES[c.key] : c.compute ? kindLabel(c) : "Column label"} onChange={(e) => setCol(colId(c), { label: e.target.value })} className="min-w-0 flex-1 rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[11px]" aria-label={`${kindLabel(c)} label`} />
                <div className="flex w-[72px] items-center rounded-md border border-[var(--border-card)] bg-[var(--bg-input)]">
                  <input type="number" min={4} max={60} step={0.5} value={c.width} onChange={(e) => setCol(colId(c), { width: Number(e.target.value) })} className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-[10px]" aria-label={`${kindLabel(c)} width`} />
                  <span className="pr-1.5 text-[9px] text-[var(--text-tertiary)]">%</span>
                </div>
                {c.key === "qty" ? <button type="button" onClick={() => setQtyOpen((v) => !v)} className="rounded p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" aria-label="Qty settings"><Settings2 size={13} /></button> : null}
                <button type="button" onClick={() => move(colId(c), -1)} disabled={i === 0} className="rounded p-0.5 text-[var(--text-tertiary)] disabled:opacity-30 hover:text-[var(--text-primary)]" aria-label={`Move ${kindLabel(c)} left`}><ChevronUp size={13} /></button>
                <button type="button" onClick={() => move(colId(c), 1)} disabled={i === t.columns.length - 1} className="rounded p-0.5 text-[var(--text-tertiary)] disabled:opacity-30 hover:text-[var(--text-primary)]" aria-label={`Move ${kindLabel(c)} right`}><ChevronDown size={13} /></button>
                {!c.key ? <button type="button" onClick={() => remove(colId(c))} className="rounded p-0.5 text-[var(--text-tertiary)] hover:text-red-600" aria-label={`Remove ${kindLabel(c)} column`}><Trash2 size={13} /></button> : null}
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
        <div className="rounded-md border border-[var(--border-card)]">
          <button type="button" onClick={() => setAddOpen((v) => !v)} className="flex w-full items-center justify-between px-2 py-1.5 text-[11px] font-bold text-[var(--text-primary)]">
            <span className="flex items-center gap-1.5"><Plus size={13} />Add column</span>
            <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">{t.columns.length}/{MAX_TABLE_COLUMNS}</span>
          </button>
          {addOpen ? (
            <div className="space-y-1 border-t border-[var(--border-card)] p-2">
              {COMPUTED.map((c) => (
                <button key={c.compute} type="button" disabled={!canAddComputed(c.compute)} onClick={() => add({ key: "", compute: c.compute, label: "", width: 8, align: "" })}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-input)] disabled:opacity-40">
                  <span className="font-semibold">{c.label}</span><span className="text-[10px] text-[var(--text-tertiary)]">{c.hint}</span>
                </button>
              ))}
              <button type="button" disabled={customCount >= MAX_CUSTOM_COLUMNS || t.columns.length >= MAX_TABLE_COLUMNS} onClick={() => add({ key: "", compute: "", label: "New column", width: 10, align: "" })}
                className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-input)] disabled:opacity-40">
                <span className="font-semibold">Custom column</span><span className="text-[10px] text-[var(--text-tertiary)]">{customCount}/{MAX_CUSTOM_COLUMNS} · label only, filled per quotation</span>
              </button>
            </div>
          ) : null}
        </div>
        <p className="rounded-md bg-[var(--bg-input)] px-2 py-1.5 text-[10px] leading-snug text-[var(--text-tertiary)]">Discount columns read the discount typed on each quotation line (Management prefills it). The discount reduces the line&apos;s taxable value; the totals print it above the sub total. A custom column is a free heading — it prints empty until the quotation data carries a value for it. HSN/SAC still travels inside the item description.</p>
      </Accordion>

      <Accordion title="Pagination" subtitle={`1 page up to ${t.singlePageMaxItems} items`} defaultOpen>
        <Field label="Items that still fit on one page" hint="The quotation stays on a single sheet until the table carries more lines than this; past it the table continues on the next page. Text is never shrunk to force a fit.">
          <NumberInput value={t.singlePageMaxItems} min={1} max={60} step={1} suffix="lines" onChange={(v) => update((d) => { d.table.singlePageMaxItems = v; })} />
        </Field>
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