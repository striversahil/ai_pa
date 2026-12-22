"use client";

import React, { useState } from "react";
import ItemRateForm from "@/components/ItemRateForm";
import KnownRatesPicker from "@/components/KnownRatesPicker";
import type { KnownRateRow as KnownPick } from "@/enquiry/api";
import LoopCards from "@/components/LoopCards";
import ItemQueries from "@/components/enquiry-threads/ItemQueries";
import type { EnquiryItem, EnquiryItemRate } from "@/types";
import { historyDateChip } from "@/types";
import { isOpenSpecFlag, isSpecDraftPendingManagement, openLoops } from "@/enquiry/queue";
import { filesToUploadedMedia, dragHasFiles } from "@/lib/imageFiles";

interface ProcurementItemCardProps {
  item: EnquiryItem;
  itemIdx: number;
  onAddRate: (rate: EnquiryItemRate) => void;
  onEditRate: (rateIdx: number, rate: EnquiryItemRate) => void;
  onLoopOpen: (kind: import("@/types").LoopKind, text: string, media?: import("@/types").EnquiryMedia[]) => void;
  onLoopAnswer: (id: string, text: string, media?: import("@/types").EnquiryMedia[]) => void;
  onLoopWithdraw: (id: string) => void;
  onOpenLightbox: (url: string, list?: string[], idx?: number) => void;
  onAddItemMedia?: (media: import("@/types").EnquiryMedia[]) => void;
  /** Procurement bypass: mark this line priced-from-price-list (true) or undo
   *  it (false). Sets rateAvailable + the "Refer to price list" note. */
  onReferPriceList?: (refer: boolean) => void;
  /** Delete one vendor quote — sends its explicit removedRates key. */
  onRemoveRate?: (rateIdx: number) => void;
  /** Escalate this unquoted item to Management for a final-price decision. */
  onRequestManagementRate?: () => void;
  /** History rendering: given rates visible, all mutation UI hidden. */
  readOnly?: boolean;
  /** Late-quote window: the row is finalized (committed) but still accepting
   *  NEW vendor quotes — each addition reopens the decision automatically.
   *  Edit/remove/flag stay locked; only the Add form opens. */
  lateQuote?: boolean;
}

// One compact procurement work card: spec + attachments on top, already-given
// rates as tight rows (editable in place), add-rate and incorrect-spec forms
// collapsed behind buttons so the queue stays scannable. A flagged item shows
// its hold banner (held from Management) but still allows adding/editing
// vendor rates while Sales fixes the spec — they queue until the fix clears.
export default function ProcurementItemCard({
  item, itemIdx, onAddRate, onEditRate, onLoopOpen, onLoopAnswer, onLoopWithdraw, onOpenLightbox, onAddItemMedia,
  onReferPriceList, onRemoveRate, onRequestManagementRate,
  readOnly = false,
  lateQuote = false,
}: ProcurementItemCardProps) {
  const [showAdd, setShowAdd] = useState(false);
  // Vendor seeded into a fresh quote — one vendor may hold several quotes for
  // the same product (different size / spec / terms).
  const [addSeed, setAddSeed] = useState<{ vendor?: string }>({});
  const [showKnown, setShowKnown] = useState(false);
  const [editingRate, setEditingRate] = useState<number | null>(null);
  const [refError, setRefError] = useState<string | null>(null);
  const [refDropRi, setRefDropRi] = useState<number | null>(null);

  const rates = item.rates ?? [];
  // Hold banner/chip follow the OPEN spec record only — answered asks are
  // audit trail, never a hold.
  const flagged = isOpenSpecFlag(item);
  const specDraft = isSpecDraftPendingManagement(item);
  const hasFinalRate = item.finalRate !== undefined && item.finalRate !== null;
  const canRequestManagementRate = !readOnly && !lateQuote && !!onRequestManagementRate
    && !item.rateAvailable && !(item as any).notAvailable && !item.internalRates
    && !flagged && !hasFinalRate && rates.length === 0
    && openLoops(item, 'not_available').length === 0;
  const openQuery = openLoops(item, 'query')[0];
  const alternateRequested = !!openQuery;
  const alternateFromMgmt = openQuery?.holder === 'management';
  const media = item.media ?? [];
  // Repeat vendors are normal (several quotes from one supplier). Number the
  // repeats so two rows from the same vendor are never indistinguishable.
  const vendorKey = (r: EnquiryItemRate) => String(r.vendor ?? '').trim().toLowerCase();
  const vendorTotals = rates.reduce<Record<string, number>>((acc, r) => {
    const k = vendorKey(r);
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});
  const vendorSeen: Record<string, number> = {};
  const images = media.map((m) => m.url).filter(Boolean);

  // Per-vendor reference attachments: each quote carries its own photos /
  // drawings / PDFs. The selected vendor's refs forward to sales with the
  // final rate; losing quotes' refs stay internal.
  const pickKnownRate = (r: KnownPick, productName: string) => {
    const specBits = Object.entries(r.specs ?? {}).map(([k, v]) => `${k}: ${String(v)}`.slice(0, 80));
    const metaBits = [
      r.unit ? `Unit: ${r.unit}` : "",
      r.moq ? `MOQ: ${r.moq}` : "",
      r.deliveryDays != null ? `Delivery: ${r.deliveryDays}d` : "",
    ].filter(Boolean);
    onAddRate({
      vendor: r.vendorName,
      rate: r.pricePerUnit,
      size: r.unit || undefined,
      discountPercent: r.discountPercent ?? undefined,
      description: [...specBits, ...metaBits].join(" · ").slice(0, 500) || undefined,
    });
    onLoopOpen("note", `Quote imported from Product Line · ${productName || item.name || "item"} — ${r.vendorName} ₹${Number(r.pricePerUnit).toLocaleString("en-IN")}`);
    setShowKnown(false);
  };
  const attachRateRefs = async (ri: number, files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setRefError(null);
    const { media, skipped } = await filesToUploadedMedia(files);
    if (skipped.length > 0) setRefError(`Skipped: ${skipped.join(", ")}`);
    if (media.length === 0) return;
    const cur = rates[ri];
    if (!cur) return;
    onEditRate(ri, { ...cur, references: [...(cur.references ?? []), ...media] });
  };

  const removeRateRef = (ri: number, mi: number) => {
    const cur = rates[ri];
    if (!cur) return;
    onEditRate(ri, { ...cur, references: (cur.references ?? []).filter((_, j) => j !== mi) });
  };

  return (
    <div className="rounded-xl border border-[var(--border-card)]/70 bg-[var(--bg-input)]/20 p-3 space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-xs font-extrabold text-[var(--text-primary)]">
          Item {itemIdx + 1}{item.name ? ` — ${item.name}` : ""}
        </span>
        {item.qty && (
          <span className="text-[10px] font-bold text-[var(--text-secondary)]">Qty: {item.qty}</span>
        )}
        <span className={`ml-auto px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border whitespace-nowrap ${
          item.rateAvailable || item.internalRates
            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
            : flagged
            ? "bg-red-500/10 text-red-500 border-red-500/30"
            : alternateRequested
              ? "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/40"
            : rates.length === 0
              ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
              : "bg-zinc-500/10 text-zinc-500 border-zinc-500/30"
        }`}>
          {/* Rate available = decided automatically; internalRates = procurement
              completed and Management owes the final price. */}
          {item.rateAvailable
            ? "Decided · rate available"
            : item.internalRates
              ? (hasFinalRate ? "Completed — Management priced" : "Completed — sent to Management")
              : specDraft ? "Fix spec requested — with management" : flagged ? "Awaiting sales fix" : alternateRequested ? (alternateFromMgmt ? "Query with management" : "Alternate requested") : rates.length === 0 ? "Needs rates" : `${rates.length} rate${rates.length === 1 ? "" : "s"}`}
        </span>
        {(item as any).notAvailable && (
          <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border whitespace-nowrap bg-[var(--surface-soft)] text-[var(--text-secondary)] border-[var(--border-card)]">
            Not available
          </span>
        )}
        {openLoops(item, 'not_available').length > 0 && !(item as any).notAvailable && (
          <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border whitespace-nowrap bg-amber-500/10 text-amber-600 border-amber-500/30">
            Not available requested
          </span>
        )}
      </div>

      {item.spec && (
        <p className="text-xs text-[var(--text-secondary)] font-medium whitespace-pre-wrap leading-relaxed">{item.spec}</p>
      )}

      {item.expectedRate !== undefined && item.expectedRate !== null && (
        <div className="rounded-lg border border-sky-500/25 bg-sky-500/5 p-2 text-[11px] leading-relaxed">
          <p className="font-extrabold text-sky-600 dark:text-sky-400">
            🎯 Client expects ₹{Number(item.expectedRate).toLocaleString("en-IN")} — negotiate vendors toward this
          </p>
          {item.expectedNote && (
            <p className="mt-0.5 text-[var(--text-secondary)] whitespace-pre-wrap">{item.expectedNote}</p>
          )}
        </div>
      )}

      <LoopCards
        item={item}
        mode="procurement"
        readOnly={readOnly}
        onOpen={(kind, text, media) => onLoopOpen(kind, text, media)}
        onAnswer={(id, text, media) => onLoopAnswer(id, text, media)}
        onWithdraw={(id) => onLoopWithdraw(id)}
        onOpenLightbox={onOpenLightbox}
        askKinds={["spec", "not_available"]}
        askLabels={{ spec: "Incorrect Spec", not_available: "Not Available" }}
      />
      {/* Private queries with Management (enquiry-threads) — open even on read-only lines. */}
      <ItemQueries itemIndex={itemIdx} itemName={item.name} />

      {media.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {media.map((m, mi) => (
            m.type === "video" ? (
              <video key={mi} src={m.url} controls preload="metadata"
                className="w-24 h-14 rounded-lg object-cover border border-[var(--border-card)] bg-black" />
            ) : m.type === "pdf" ? (
              <a key={mi} href={m.url} download={m.name || `item-doc-${mi + 1}.pdf`}
                className="px-2 py-1.5 rounded-lg border border-[var(--border-card)] bg-red-500/10 hover:bg-red-500/20 transition-colors cursor-pointer text-[10px] font-bold text-[var(--text-primary)] truncate max-w-[10rem]">
                {m.name || "PDF"}
              </a>
            ) : (
              <img key={mi} src={m.url} alt={`Attachment ${mi + 1}`}
                className="w-12 h-12 rounded-lg object-cover border border-[var(--border-card)] cursor-zoom-in"
                onClick={() => onOpenLightbox(m.url, images.length > 0 ? images : [m.url], Math.max(0, images.indexOf(m.url)))} loading="lazy" decoding="async" />
            )
          ))}
        </div>
      )}

      {(item as any).notAvailable && (
        <div className="rounded-lg border border-[var(--border-card)] bg-[var(--surface-sunken)] p-2.5 text-[11px] leading-relaxed">
          <p className="font-extrabold text-[var(--text-secondary)] uppercase tracking-wide text-[10px]">Not available — visible to sales (approved by management)</p>
          {(item as any).notAvailableReason && (
            <p className="mt-0.5 text-[var(--text-secondary)] whitespace-pre-wrap">{String((item as any).notAvailableReason)}</p>
          )}
          <p className="mt-1 text-[var(--text-tertiary)]">
            Marked {historyDateChip((item as any).notAvailableAt) || "recently"} · Sales sees this as not available.
          </p>
        </div>
      )}

      {item.internalRates && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-[11px] leading-relaxed">
          <p className="font-extrabold text-emerald-600 dark:text-emerald-400 uppercase tracking-wide text-[10px]">
            {hasFinalRate ? "Completed — Management priced" : "Completed — sent to Management"}
          </p>
          <p className="mt-0.5 text-[var(--text-secondary)]">
            {hasFinalRate
              ? "Management has entered the final price for Sales. Procurement is done on this item."
              : "Procurement work on this item is complete. Management will enter the final price."}
          </p>
        </div>
      )}

      {item.rateAvailable && item.rateAvailableNote && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-[11px] leading-relaxed">
          <p className="font-extrabold text-emerald-600 dark:text-emerald-400 uppercase tracking-wide text-[10px]">
            Rate available — {String(item.rateAvailableNote)}
          </p>
          <p className="mt-1 text-[var(--text-tertiary)]">
            No vendor quote needed — sales prices this line from the price list.
          </p>
          {onReferPriceList && String(item.rateAvailableNote) === "Refer to price list" && (
            <button type="button" onClick={() => onReferPriceList(false)}
              className="mt-1.5 text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer bg-transparent border-0 p-0">
              Undo price-list referral
            </button>
          )}
        </div>
      )}

      {rates.length > 0 && (
        <ul className="space-y-1">
          {rates.map((r, ri) => {
            const refs = r.references ?? [];
            const refImages = refs.filter((m) => m.type !== "video" && m.type !== "pdf").map((m) => m.url).filter(Boolean);
            return (
            <li key={ri}
              onDragOver={!readOnly ? (e) => { if (dragHasFiles(e)) { e.preventDefault(); if (refDropRi !== ri) setRefDropRi(ri); } } : undefined}
              onDragLeave={!readOnly ? () => { if (refDropRi === ri) setRefDropRi(null); } : undefined}
              onDrop={!readOnly ? (e) => { if (dragHasFiles(e)) { e.preventDefault(); setRefDropRi(null); void attachRateRefs(ri, e.dataTransfer.files); } } : undefined}
              className={`rounded-lg border px-2 py-1.5 transition-colors ${!readOnly && refDropRi === ri ? "border-brand-indigo bg-brand-indigo/10" : "border-[var(--border-card)]/60"}`}
            >
              {editingRate === ri ? (
                <ItemRateForm
                  initial={r}
                  submitLabel="Save"
                  onCancel={() => setEditingRate(null)}
                  onAdd={(next) => { onEditRate(ri, next); setEditingRate(null); }}
                />
              ) : (
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="font-bold text-[var(--text-primary)] truncate flex-1 min-w-0">{r.vendor}{(() => {
                    const k = vendorKey(r);
                    if ((vendorTotals[k] ?? 0) < 2) return null;
                    vendorSeen[k] = (vendorSeen[k] ?? 0) + 1;
                    return <span title="This vendor has more than one quote on this item" className="ml-1 text-[9px] font-extrabold text-[var(--text-tertiary)]">#{vendorSeen[k]}</span>;
                  })()}{(r as any)?.size ? <span className="font-semibold text-[var(--text-secondary)]"> · {String((r as any).size).slice(0, 60)}</span> : ""}</span>
                  {r.specSame === false && (
                    <span className="px-1 py-0.5 rounded text-[8px] font-extrabold uppercase tracking-wide bg-amber-500/10 text-amber-500 border border-amber-500/30 flex-shrink-0">Spec differs</span>
                  )}
                  {r.quotedAt && (
                    <span className="text-[9px] text-[var(--text-tertiary)] flex-shrink-0">{historyDateChip(r.quotedAt)}</span>
                  )}
                  <span className="font-mono text-[var(--text-secondary)] whitespace-nowrap">₹{Number(r.rate).toLocaleString("en-IN")}</span>
                  {item.expectedRate !== undefined && item.expectedRate !== null && Number(r.rate) <= Number(item.expectedRate) && (
                    <span className="px-1 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex-shrink-0">✓ within target</span>
                  )}
                  {r.discountPercent !== undefined && r.discountPercent !== null && (
                    <span className="px-1 py-0.5 rounded text-[9px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex-shrink-0">{Number(r.discountPercent).toString()}% off</span>
                  )}
                  {!readOnly && (
                    <button type="button" onClick={() => { setEditingRate(ri); setShowAdd(false); }}
                      title="Edit rate"
                      className="text-[var(--color-brand-indigo)] hover:opacity-80 font-bold cursor-pointer bg-transparent border-0 flex-shrink-0 px-0.5">✎</button>
                  )}
                  {!readOnly && (
                    <button type="button" onClick={() => { setAddSeed({ vendor: r.vendor }); setShowAdd(true); setEditingRate(null); }}
                      title="Add another quote from this vendor — different size, spec or terms"
                      className="text-brand-indigo hover:opacity-80 font-extrabold cursor-pointer bg-transparent border-0 flex-shrink-0 px-0.5">+</button>
                  )}
                  {!readOnly && !lateQuote && !hasFinalRate && !item.internalRates && onRemoveRate && (
                    <button type="button" onClick={() => onRemoveRate(ri)}
                      title="Delete this vendor rate"
                      className="text-[var(--text-tertiary)] hover:text-red-400 font-bold cursor-pointer bg-transparent border-0 flex-shrink-0 px-0.5">×</button>
                  )}
                </div>
              )}
              {editingRate !== ri && r.description && (
                <p className="text-[10px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed mt-0.5">{r.description}</p>
              )}
              {editingRate !== ri && (r as any).salesNote && (
                <p className="text-[10px] text-emerald-600 dark:text-emerald-400 whitespace-pre-wrap leading-relaxed mt-0.5 border-l-2 border-emerald-500/30 pl-2"><span className="font-bold">For sales: </span>{String((r as any).salesNote)}</p>
              )}
              {editingRate !== ri && r.specSame === false && r.specDiff && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 whitespace-pre-wrap leading-relaxed mt-0.5">
                  <span className="font-bold">Their spec: </span>{r.specDiff}
                </p>
              )}
              {editingRate !== ri && (
                <div className="mt-1 space-y-1">
                  {refs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {refs.map((m, mi) => (
                        <div key={mi} className="relative flex-shrink-0">
                          {m.type === "video" ? (
                            <video src={m.url} controls preload="metadata" className="w-20 h-12 rounded-lg object-cover border border-[var(--border-card)] bg-black" />
                          ) : m.type === "pdf" ? (
                            <a href={m.url} download={m.name || `vendor-ref-${mi + 1}.pdf`}
                              className="block px-2 py-1.5 rounded-lg border border-[var(--border-card)] bg-red-500/10 hover:bg-red-500/20 transition-colors text-[10px] font-bold text-[var(--text-primary)] truncate max-w-[8rem]">
                              {m.name || "PDF"}
                            </a>
                          ) : (
                            <img src={m.url} alt={`Vendor reference ${mi + 1}`}
                              className="w-12 h-12 rounded-lg object-cover border border-[var(--border-card)] cursor-zoom-in"
                              onClick={() => onOpenLightbox(m.url, refImages.length > 0 ? refImages : [m.url], Math.max(0, refImages.indexOf(m.url)))} loading="lazy" decoding="async" />
                          )}
                          {!readOnly && (
                            <button type="button" onClick={() => removeRateRef(ri, mi)} title="Remove reference"
                              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/70 text-white text-[10px] font-bold cursor-pointer border border-white/20">×</button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {!readOnly && (
                    <label className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-indigo hover:opacity-80 cursor-pointer">
                      + Reference
                      <input type="file" multiple accept="image/*,video/*,.pdf,application/pdf" className="hidden"
                        onChange={(e) => { void attachRateRefs(ri, e.target.files); e.target.value = ""; }} />
                    </label>
                  )}
                  {refError && <p className="text-[10px] font-semibold text-[var(--color-danger)]">{refError}</p>}
                </div>
              )}
            </li>
            );
          })}
        </ul>
      )}

      {(!readOnly || lateQuote) && !item.internalRates && (
        <div className="space-y-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            {!showKnown && (
              <button type="button" onClick={() => { setShowKnown(true); setShowAdd(false); setEditingRate(null); }}
                className="px-2.5 py-1.5 bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/20 font-bold text-[11px] rounded-lg cursor-pointer border-0 whitespace-nowrap">
                📚 Known rates
              </button>
            )}
            {/* Refer to price list: skip the quoting loop entirely and let Sales
                price the line from the shared price list. Hidden once management
                committed a rate (never override a decision). */}
            {!readOnly && !lateQuote && item.finalRate === undefined && onReferPriceList && (
              <button type="button"
                onClick={() => onReferPriceList(true)}
                title="Mark this line rate available from the price list — no vendor quote needed, skips the management loop"
                className="px-2.5 py-1.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 font-bold text-[11px] rounded-lg cursor-pointer border-0 whitespace-nowrap">
                📋 Refer to price list
              </button>
            )}
            {canRequestManagementRate && (
              <button type="button"
                onClick={() => onRequestManagementRate?.()}
                title="Complete this item from procurement and ask Management to enter the final price"
                className="px-2.5 py-1.5 bg-violet-500/10 text-violet-600 dark:text-violet-400 hover:bg-violet-500/20 font-bold text-[11px] rounded-lg cursor-pointer border-0 whitespace-nowrap">
                Management rate
              </button>
            )}
            {showKnown && (
              <button type="button" onClick={() => setShowKnown(false)}
                className="px-2 py-1 font-bold text-[11px] rounded-lg cursor-pointer border-0 bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                Close known rates
              </button>
            )}
          </div>
          {lateQuote && readOnly && (
            <p className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">Finalized row — a new quote reopens the decision for management.</p>
          )}
          {flagged && !readOnly && (
            <p className="text-[10px] font-semibold text-red-400/80">
              {specDraft
                ? "Fix spec requested — management confirms/edits it before sending to Sales. Vendor rates can still be added."
                : "Spec flagged — held from management, but you can still add vendor rates while sales replies."}
            </p>
          )}
          {showKnown && (
            <div className="w-full">
              <KnownRatesPicker
                itemName={item.name ?? ""}
                itemSpec={item.spec}
                itemQty={item.qty}
                selectLabel="Add this quote"
                onSelect={pickKnownRate}
              />
            </div>
          )}
          {showAdd ? (
            <div className="w-full">
              <ItemRateForm
                key={addSeed.vendor ?? "blank"}
                seedVendor={addSeed.vendor}
                submitLabel="Add rate"
                onCancel={() => { setShowAdd(false); setAddSeed({}); }}
                onAdd={(rate) => { onAddRate(rate); setShowAdd(false); setAddSeed({}); }}
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { setAddSeed({}); setShowAdd(true); setEditingRate(null); }}
                className="px-2.5 py-1.5 bg-brand-indigo/10 text-brand-indigo hover:bg-brand-indigo/20 font-bold text-[11px] rounded-lg cursor-pointer border-0 whitespace-nowrap">
                + Add vendor rate
              </button>
              <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">
                One vendor can hold several quotes — use + on a row to add another size/spec.
              </span>
            </div>
          )}
        </div>
      )}

    </div>
  );
}
