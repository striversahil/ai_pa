"use client";

// QuoteItemEditor — per-item edits of a quotation (pre-filled from the
// management final price; rate-available lines start blank for the agent's own
// price). Template + columns are fixed by the sales head; only lines change.
// Live preview math = core-quote/document.ts#computeLine (mirror of the server).
// Item order is the agent's: drag the handle (or ↑/↓ on it) to place a line
// above/below another (founder ask 2026-12-18).
import React, { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { computeLine, computeTotals, money, reorderItem } from "@/core-quote/document";
import type { CoreQuoteItem, GstMode, QuoteColumnLabels } from "@/core-quote/types";
import { ItemMediaStrip } from "@/components/EnquiryMediaStrip";
import { filesToUploadedMedia } from "@/lib/imageFiles";

const INPUT = "w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo";
const SOURCE_LABEL: Record<string, string> = { management: "Mgmt price", "rate-available": "Your price", manual: "Typed" };
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function priceLines(items: CoreQuoteItem[], mode: GstMode): CoreQuoteItem[] {
  return items.map((it, i) => (
    it.kind === "section"
      ? { ...it, no: i + 1, qty: 0, rate: 0, discountPct: 0, gstPct: 0, gstAmount: 0, amount: 0 }
      : { ...it, no: i + 1, ...computeLine(it, mode) }
  ));
}

export default function QuoteItemEditor({
  items, onChange, labels, gstMode, defaultGst, showSummary = true,
  showDiscount = true, editableMedia = true, showRateSource = true, lockedItems,
}: {
  items: CoreQuoteItem[];
  onChange: (next: CoreQuoteItem[]) => void;
  labels: QuoteColumnLabels;
  gstMode: GstMode;
  defaultGst: number;
  /** The totals row beside Add item (hidden when the host owns the footer). */
  showSummary?: boolean;
  /** Sales orders have no per-line discount (it is folded into the net rate). */
  showDiscount?: boolean;
  /** Line attachments are copied at Accept and are read-only on the floor. */
  editableMedia?: boolean;
  /** Hide the price-source badge (a sales order has no management price). */
  showRateSource?: boolean;
  /** Line ids whose rate/GST is locked (that quantity already shipped). */
  lockedItems?: Set<string>;
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<{ index: number; pos: "before" | "after" } | null>(null);
  const [mediaError, setMediaError] = useState("");
  const set = (i: number, patch: Partial<CoreQuoteItem>) => onChange(priceLines(items.map((it, j) => (j === i ? { ...it, ...patch } : it)), gstMode));
  const remove = (i: number) => onChange(priceLines(items.filter((_, j) => j !== i), gstMode));
  const add = () => onChange(priceLines([...items, { no: 0, itemIndex: -1, kind: "item", name: "", description: "", media: [], qty: 1, unit: "", rate: 0, discountPct: 0, gstPct: defaultGst, gstAmount: 0, amount: 0, rateSource: "manual" }], gstMode));
  const addSection = () => onChange(priceLines([...items, { no: 0, itemIndex: -1, kind: "section", name: "", description: "", media: [], qty: 0, unit: "", rate: 0, discountPct: 0, gstPct: 0, gstAmount: 0, amount: 0, rateSource: "manual" }], gstMode));
  const removeMedia = (i: number, mediaIdx: number) =>
    set(i, { media: (items[i]?.media ?? []).filter((_, j) => j !== mediaIdx) });
  const addMedia = async (i: number, files: FileList | null) => {
    if (!files || files.length === 0) return;
    setMediaError("");
    const list = Array.from(files);
    const tooBig = list.find((f) => f.size > MAX_ATTACHMENT_BYTES);
    if (tooBig) setMediaError(`"${tooBig.name}" exceeds 10MB and was skipped.`);
    const { media, skipped } = await filesToUploadedMedia(list.filter((f) => f.size <= MAX_ATTACHMENT_BYTES));
    if (skipped.length > 0) setMediaError((prev) => [prev, `Skipped: ${skipped.join(", ")}`].filter(Boolean).join(" "));
    if (media.length === 0) return;
    set(i, { media: [...(items[i]?.media ?? []), ...media] });
  };
  const totals = computeTotals(items);
  const n = (v: string) => (v === "" ? 0 : Number(v));
  const resetDrag = () => { setDragIndex(null); setDropTarget(null); };
  const colCount = 8 + (showDiscount ? 1 : 0);
  const isLocked = (it: CoreQuoteItem) => !!lockedItems?.has(String((it as any).__itemId ?? ""));
  const applyReorder = (from: number, over: number, pos: "before" | "after") => {
    const next = reorderItem(items, from, over, pos);
    if (next.every((it, idx) => it === items[idx])) return;
    onChange(priceLines(next, gstMode));
  };

  return (
    <div className="space-y-2">
      <div className="space-y-2 md:hidden">
        {items.map((it, i) => {
          const section = it.kind === "section";
          const locked = isLocked(it);
          return (
            <div key={i} className={`space-y-2 rounded-xl border border-[var(--border-card)] p-3 ${section ? "bg-zinc-50 dark:bg-zinc-900/40" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-[var(--text-tertiary)]">#{i + 1} {section ? "Section" : "Item"}</span>
                <div className="flex items-center gap-1">
                  <button type="button" disabled={i === 0} onClick={() => applyReorder(i, i - 1, "before")} aria-label={`Move item ${i + 1} up`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-card)] bg-transparent text-xs text-[var(--text-secondary)] disabled:opacity-30">↑</button>
                  <button type="button" disabled={i === items.length - 1} onClick={() => applyReorder(i, i + 1, "after")} aria-label={`Move item ${i + 1} down`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-card)] bg-transparent text-xs text-[var(--text-secondary)] disabled:opacity-30">↓</button>
                  <button type="button" onClick={() => remove(i)} aria-label={`Remove ${section ? "section" : "item"} ${i + 1}`}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border-card)] bg-transparent text-[var(--text-tertiary)] hover:text-[var(--color-danger)]"><Trash2 size={15} /></button>
                </div>
              </div>
              {section ? (
                <>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{labels.name}</span>
                    <input className={`${INPUT} py-2 font-bold`} value={it.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Section header (e.g. Supply Items)" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Section note</span>
                    <textarea className={`${INPUT} py-2`} rows={2} value={it.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="Optional section note" />
                  </label>
                </>
              ) : (
                <>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{labels.name}</span>
                    <input className={`${INPUT} py-2`} value={it.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Item name" />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Spec / description</span>
                    <textarea className={`${INPUT} py-2`} rows={2} value={it.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="Spec / description" />
                  </label>
                  <ItemMediaStrip media={it.media} onRemove={editableMedia ? (mi) => removeMedia(i, mi) : undefined} />
                  {editableMedia ? (
                    <label className="inline-flex min-h-10 cursor-pointer items-center gap-1 text-[11px] font-bold text-brand-indigo hover:opacity-80">
                      + Add attachment
                      <input type="file" multiple accept="image/*,video/*,.pdf,application/pdf" className="hidden"
                        onChange={(e) => { void addMedia(i, e.target.files); e.target.value = ""; }} />
                    </label>
                  ) : null}
                  {showRateSource ? (
                    <div><Badge tone={it.rateSource === "management" ? "success" : it.rateSource === "rate-available" ? "warning" : "neutral"}>{SOURCE_LABEL[it.rateSource]}</Badge></div>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{labels.rate}</span>
                      <input type="number" min={0} step="0.01" inputMode="decimal" disabled={locked}
                        title={locked ? "Already dispatched — the rate is locked" : undefined}
                        className={`${INPUT} py-2 ${it.rate <= 0 ? "border-[var(--color-warning)]" : ""} disabled:opacity-60`}
                        value={it.rate || ""} onChange={(e) => set(i, { rate: n(e.target.value) })}
                        placeholder={it.rateSource === "rate-available" ? "Your rate" : undefined} />
                    </label>
                    {showDiscount ? (
                      <label className="block space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Disc %</span>
                        <input type="number" min={0} max={100} step="0.01" inputMode="decimal" className={`${INPUT} py-2`}
                          value={it.discountPct || ""} onChange={(e) => set(i, { discountPct: Math.min(100, Math.max(0, n(e.target.value))) })} placeholder="0" />
                      </label>
                    ) : null}
                    <label className="block space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{labels.qty}</span>
                      <input type="number" min={0} step="any" inputMode="decimal" className={`${INPUT} py-2`} value={it.qty || ""} onChange={(e) => set(i, { qty: n(e.target.value) })} />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Unit</span>
                      <input className={`${INPUT} py-2`} value={it.unit} onChange={(e) => set(i, { unit: e.target.value })} />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{labels.gst} %</span>
                      <input type="number" min={0} max={100} step="0.01" inputMode="decimal" disabled={locked}
                        title={locked ? "Already dispatched — GST is locked" : undefined}
                        className={`${INPUT} py-2 disabled:opacity-60`} value={it.gstPct} onChange={(e) => set(i, { gstPct: n(e.target.value) })} />
                    </label>
                    <div className="flex flex-col justify-end">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{labels.amount}</span>
                      <span className="py-2 text-right text-sm font-extrabold tabular-nums text-[var(--text-primary)]">{money(it.amount)}</span>
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-card)] md:block">
        <table className="w-full min-w-[760px] text-xs">
          <thead className="bg-[var(--bg-input)] text-left text-[11px] text-[var(--text-secondary)]">
            <tr>
              <th className="px-2 py-1.5" title="Drag the handle to reorder items">#</th>
              <th className="px-2 py-1.5">{labels.name}</th>
              <th className="w-24 px-2 py-1.5">{labels.rate}</th>
              {showDiscount ? (
                <th className="w-16 px-2 py-1.5" title="Customer discount on the list rate (Management's offer, editable before the client answers)">Disc %</th>
              ) : null}
              <th className="w-20 px-2 py-1.5">{labels.qty}</th>
              <th className="w-16 px-2 py-1.5">Unit</th>
              <th className="w-16 px-2 py-1.5">{labels.gst} %</th>
              <th className="w-24 px-2 py-1.5 text-right">{labels.amount}</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => {
              const marked = dragIndex !== null && dropTarget?.index === i && dragIndex !== i;
              const section = it.kind === "section";
              return (
                <tr
                  key={i}
                  onDragOver={(e) => {
                    if (dragIndex === null) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pos = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
                    setDropTarget((prev) => (prev?.index === i && prev.pos === pos ? prev : { index: i, pos }));
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                    setDropTarget((prev) => (prev?.index === i ? null : prev));
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const raw = e.dataTransfer.getData("text/plain");
                    const from = dragIndex !== null ? dragIndex : raw === "" ? null : Number(raw);
                    if (from !== null && Number.isInteger(from) && dropTarget) applyReorder(from, dropTarget.index, dropTarget.pos);
                    resetDrag();
                  }}
                  style={marked ? { boxShadow: dropTarget!.pos === "before" ? "inset 0 2px 0 0 var(--color-brand-indigo)" : "inset 0 -2px 0 0 var(--color-brand-indigo)" } : undefined}
                  className={`border-t border-[var(--border-card)] align-top ${dragIndex === i ? "opacity-50" : ""} ${section ? "bg-zinc-50 dark:bg-zinc-900/40" : ""}`}
                >
                  <td className="px-2 py-1.5 text-[var(--text-tertiary)]">
                    <span className="flex items-center gap-1">
                      <span
                        role="button"
                        tabIndex={0}
                        draggable
                        onDragStart={(e) => {
                          setDragIndex(i);
                          e.dataTransfer.effectAllowed = "move";
                          try { e.dataTransfer.setData("text/plain", String(i)); } catch { /* older browsers */ }
                        }}
                        onDragEnd={resetDrag}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowUp" && i > 0) { e.preventDefault(); applyReorder(i, i - 1, "before"); }
                          else if (e.key === "ArrowDown" && i < items.length - 1) { e.preventDefault(); applyReorder(i, i + 1, "after"); }
                        }}
                        title="Drag to reorder (↑/↓ keys also move this item)"
                        aria-label={`Reorder item ${i + 1}`}
                        className="inline-flex cursor-grab select-none items-center justify-center rounded px-1 py-0.5 text-[13px] leading-none text-[var(--text-tertiary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)] active:cursor-grabbing"
                      >⋮⋮</span>
                      <span>{i + 1}</span>
                    </span>
                  </td>
                  {section ? (
                    <>
                      <td colSpan={colCount - 2} className="space-y-1 px-2 py-1.5">
                        <input className={`${INPUT} font-bold`} value={it.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Section header (e.g. Supply Items)" />
                        <textarea className={INPUT} rows={1} value={it.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="Optional section note" />
                      </td>
                      <td className="px-1 py-1.5">
                        <button type="button" onClick={() => remove(i)} className="rounded p-1 text-[var(--text-tertiary)] hover:text-[var(--color-danger)]" aria-label={`Remove section ${i + 1}`}><Trash2 size={13} /></button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="space-y-1 px-2 py-1.5">
                        <input className={INPUT} value={it.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="Item name" />
                        <textarea className={INPUT} rows={1} value={it.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="Spec / description" />
                        <ItemMediaStrip media={it.media} onRemove={editableMedia ? (mi) => removeMedia(i, mi) : undefined} />
                        {editableMedia ? (
                          <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-brand-indigo hover:opacity-80">
                            + Add attachment
                            <input
                              type="file"
                              multiple
                              accept="image/*,video/*,.pdf,application/pdf"
                              className="hidden"
                              onChange={(e) => { void addMedia(i, e.target.files); e.target.value = ""; }}
                            />
                          </label>
                        ) : null}
                        {showRateSource ? (
                          <Badge tone={it.rateSource === "management" ? "success" : it.rateSource === "rate-available" ? "warning" : "neutral"}>{SOURCE_LABEL[it.rateSource]}</Badge>
                        ) : null}
                      </td>
                      <td className="px-2 py-1.5"><input type="number" min={0} step="0.01" disabled={isLocked(it)} title={isLocked(it) ? "Already dispatched — the rate is locked" : undefined} className={`${INPUT} ${it.rate <= 0 ? "border-[var(--color-warning)]" : ""} disabled:opacity-60`} value={it.rate || ""} onChange={(e) => set(i, { rate: n(e.target.value) })} placeholder={it.rateSource === "rate-available" ? "Your rate" : undefined} /></td>
                      {showDiscount ? (
                        <td className="px-2 py-1.5"><input type="number" min={0} max={100} step="0.01" title="Discount off the list rate" className={INPUT} value={it.discountPct || ""} onChange={(e) => set(i, { discountPct: Math.min(100, Math.max(0, n(e.target.value))) })} placeholder="0" /></td>
                      ) : null}
                      <td className="px-2 py-1.5"><input type="number" min={0} step="any" className={INPUT} value={it.qty || ""} onChange={(e) => set(i, { qty: n(e.target.value) })} /></td>
                      <td className="px-2 py-1.5"><input className={INPUT} value={it.unit} onChange={(e) => set(i, { unit: e.target.value })} /></td>
                      <td className="px-2 py-1.5"><input type="number" min={0} max={100} step="0.01" disabled={isLocked(it)} title={isLocked(it) ? "Already dispatched — GST is locked" : undefined} className={`${INPUT} disabled:opacity-60`} value={it.gstPct} onChange={(e) => set(i, { gstPct: n(e.target.value) })} /></td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-primary)]">{money(it.amount)}</td>
                      <td className="px-1 py-1.5">
                        <button type="button" onClick={() => remove(i)} className="rounded p-1 text-[var(--text-tertiary)] hover:text-[var(--color-danger)]" aria-label={`Remove item ${i + 1}`}><Trash2 size={13} /></button>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 md:gap-3">
        <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={add} className="w-full sm:w-auto">Add item</Button>
        <Button size="sm" variant="secondary" icon={<Plus size={13} />} onClick={addSection} className="w-full sm:w-auto">Add section</Button>
        <span className="hidden text-[11px] text-[var(--text-tertiary)] md:inline">Drag ⋮⋮ (or ↑/↓) to reorder items.</span>
        {mediaError ? <span className="text-[11px] font-semibold text-[var(--color-danger)]">{mediaError}</span> : null}
        {showSummary ? (
          <p className="w-full text-xs text-[var(--text-secondary)] sm:ml-auto sm:w-auto">
            Sub total <span className="font-semibold tabular-nums">{money(totals.subTotal)}</span> · GST <span className="font-semibold tabular-nums">{money(totals.gstTotal)}</span> · Total <span className="font-bold tabular-nums text-[var(--text-primary)]">{money(totals.total)}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
