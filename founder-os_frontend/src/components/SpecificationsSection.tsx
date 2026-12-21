import React, { useState } from "react";
import { EnquiryItem, parseMoneyInput } from "../types";
import AdditionalRequirementModal from "./AdditionalRequirementModal";
import ToggleSwitch from "./ToggleSwitch";
import IntakeItemMeta from "./IntakeItemMeta";
import AiInferredProducts from "./AiInferredProducts";
import AiProcessingLoader from "./AiProcessingLoader";
import { missingForItem, unmatchedMissing, SHOW_INTAKE_REMARKS } from "../hooks/useIntake";
import { cleanQty, duplicateItem } from "./ItemBoxList";
import LoopCards from "@/components/LoopCards";
import SpecFlagChat from "@/components/SpecFlagChat";
import ItemQueries from "@/components/enquiry-threads/ItemQueries";
import { openLoops, allLoops } from "@/enquiry/loops";
import { enquiryRateState } from "@/enquiry/rate-state";
import { orderBriefFor } from "@/enquiry/brief";
import { listRateFromNet } from "@/enquiry/pricing";
import { filesToUploadedMedia, dragHasFiles } from "../lib/imageFiles";
import type { SpecificationsSectionProps } from "./specifications-section/types";
import { MAX_MEDIA_BYTES } from "./specifications-section/helpers";

export default function SpecificationsSection({ selectedEnquiry, onOpenLightbox, onAddRequirement, onUpdateItems, redacted = false, ratesMode, intake, onAcceptSuggestion, onClassifyItem }: SpecificationsSectionProps) {
  const mode: "none" | "edit" | "view" = ratesMode ?? (!!onUpdateItems ? "edit" : "none");
  const [isAddReqOpen, setIsAddReqOpen] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [draft, setDraft] = useState<EnquiryItem>({ name: "", qty: "", spec: "" });
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [rateError, setRateError] = useState<string | null>(null);
  // Sales "Negotiate — set client-expected price" editor retired 2026-11-21
  // (founder ask): sales talks rates through per-item queries now. Targets
  // already set still display read-only below.
  // Sales query ask: text + common attachment (example pic). Opens a query
  // loop held by management first (Query tab); answers land in LoopCards.
  // Procurement fulfilling with a new rate OR new item media clears it; sales may withdraw anytime.

  // Per-item loop records — always open (even after sent), sales↔procurement
  // except negotiation (expectedRate). Ask/answer per item via LoopCards.

  const items = Array.isArray(selectedEnquiry.items) ? selectedEnquiry.items : [];
  // All writes below use the updater form: the mutation applies to the LATEST
  // items at execution time (after every queued write resolved), never to this
  // render's snapshot — rapid add→delete→remark sequences can't wipe each other.
  const saveItems = (updater: (prev: EnquiryItem[]) => EnquiryItem[]) => {
    if (onUpdateItems) onUpdateItems(updater);
  };
  const editable = !!onUpdateItems && !redacted;
  // Estimate marked as sent (internal or any non-draft Zoho status, not under
  // revision) — sales may then ask about ANY item (founder ask 2026-11-21).
  const salesSent = enquiryRateState(selectedEnquiry).sent;
  // Vendor-rate collection follows the view mode, not the item-edit flag:
  // procurement ('edit') collects, management ('view') reviews. Sales
  // ('none') never sees vendor quotes — only the decided final rate per
  // item (partiality is shown once at the enquiry level) plus the
  // management answers in the loop cards below.
  const ratesEditable = !!onUpdateItems && mode === "edit";
  const [rateDrafts, setRateDrafts] = useState<Record<number, { vendor: string; description: string; rate: string; size: string; specMode: "same" | "diff"; specDiff: string }>>({});

  const blankRateDraft = () => ({ vendor: "", description: "", rate: "", size: "", specMode: "same" as const, specDiff: "" });

  const patchRateDraft = (idx: number, patch: Partial<{ vendor: string; description: string; rate: string; size: string; specMode: "same" | "diff"; specDiff: string }>) =>
    setRateDrafts((prev) => {
      const cur = prev[idx] ?? blankRateDraft();
      return { ...prev, [idx]: { ...cur, ...patch } };
    });

  const addItemRate = (idx: number) => {
    if (!onUpdateItems) return;
    const d = rateDrafts[idx] ?? { vendor: "", description: "", rate: "", size: "", specMode: "same" as const, specDiff: "" };
    const vendor = d.vendor.trim();
    const rate = parseMoneyInput(d.rate);
    if (!vendor) {
      setRateError("Enter the vendor name before adding the rate.");
      return;
    }
    if (rate === null) {
      setRateError(`"${d.rate.trim()}" is not a valid amount — use digits only (e.g. 1200 or 1200.50).`);
      return;
    }
    if (rate <= 0) {
      setRateError("Rate must be greater than ₹0.");
      return;
    }
    setRateError(null);
    const specSame = d.specMode !== "diff";
    saveItems((prev) => prev.map((it, i) => (i === idx ? { ...it, rates: [...(it.rates ?? []), {
      vendor,
      rate,
      size: d.size.trim().slice(0, 120) || undefined,
      description: d.description.trim() || undefined,
      specSame,
      specDiff: !specSame && d.specDiff.trim() ? d.specDiff.trim() : undefined,
      quotedAt: new Date().toISOString(),
    }] } : it)));
    setRateDrafts((prev) => ({ ...prev, [idx]: { vendor: "", description: "", rate: "", size: "", specMode: "same", specDiff: "" } }));
  };

  // Explicit delete (same contract as management dropRate): the removed
  // quote's identity travels in `removedRates` — a filtered rates array
  // alone removes nothing, so a stale snapshot can never wipe quotes.
  const removeItemRate = (idx: number, rateIdx: number) => {
    if (!onUpdateItems) return;
    saveItems((prev) => prev.map((it, i) => {
      if (i !== idx) return it;
      const gone: any = (it.rates ?? [])[rateIdx];
      const key = gone ? `${String(gone.vendor ?? '')}|${Number(gone.rate)}` : null;
      return {
        ...it,
        rates: (it.rates ?? []).filter((_, j) => j !== rateIdx),
        ...(key ? { removedRates: [...((it as any).removedRates ?? []), key] } : {}),
      };
    }));
  };

  const openItemMedia = (idx: number, url: string) => {
    const list = (items[idx]?.media ?? []).map((m) => m.url).filter(Boolean);
    onOpenLightbox(url, list.length > 0 ? list : [url], Math.max(0, list.indexOf(url)));
  };

  const addItemMedia = async (idx: number, files: FileList | File[] | null) => {
    if (!files || files.length === 0 || !onUpdateItems) return;
    setMediaError(null);
    const list = Array.from(files);
    const tooBig = list.find((f) => f.size > MAX_MEDIA_BYTES);
    if (tooBig) {
      setMediaError(`"${tooBig.name}" exceeds 10MB and was skipped.`);
    }
    const { media, skipped } = await filesToUploadedMedia(list.filter((f) => f.size <= MAX_MEDIA_BYTES));
    if (skipped.length > 0) {
      setMediaError((prev) => [prev, `Skipped: ${skipped.join(", ")}`].filter(Boolean).join(" "));
    }
    if (media.length === 0) return;
    saveItems((prev) => prev.map((it, i) => (i === idx ? { ...it, media: [...(it.media ?? []), ...media] } : it)));
  };

  const [dropIdx, setDropIdx] = useState<number | null>(null);

  const handleItemDrop = (idx: number, e: React.DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    setDropIdx(null);
    void addItemMedia(idx, e.dataTransfer.files);
  };

  // Explicit delete (same contract as removeItemRate): a filtered media array
  // alone cannot distinguish "last photo removed" from "queue payload arrived
  // media-stripped", so the server restores stored media on an empty incoming
  // list — deleting the only image was a silent no-op. The removed entry's
  // identity travels in `removedMedia` ["type:url"] (one marker per removal,
  // twins keep their sibling); the server applies it after the merge.
  const removeItemMedia = (idx: number, mediaIdx: number) => {
    if (!onUpdateItems) return;
    saveItems((prev) => prev.map((it, i) => {
      if (i !== idx) return it;
      const gone: any = (it.media ?? [])[mediaIdx];
      const key = gone ? `${gone.type === 'video' ? 'video' : gone.type === 'pdf' ? 'pdf' : 'image'}:${String(gone.url ?? '')}` : null;
      return {
        ...it,
        media: (it.media ?? []).filter((_, j) => j !== mediaIdx),
        ...(key ? { removedMedia: [...((it as any).removedMedia ?? []), key] } : {}),
      };
    }));
  };

  const startEdit = (idx: number) => {
    setEditingIdx(idx);
    setDraft({ ...items[idx] });
  };
  const saveEdit = () => {
    if (editingIdx === null || !onUpdateItems) return;
    if (!draft.name.trim() && !draft.qty.trim() && !draft.spec.trim()) return;
    // Manual edit takes ownership — clears the AI-split flag so the intake
    // action never overwrites a hand-corrected item.
    const { aiPending, ...draftRest } = draft as any;
    void aiPending;
    saveItems((prev) => prev.map((it, i) => (i === editingIdx ? { ...draftRest, media: it.media ?? [] } : it)));
    setEditingIdx(null);
  };
  const deleteItem = (idx: number) => {
    if (!onUpdateItems) return;
    saveItems((prev) => prev.filter((_, i) => i !== idx));
    if (editingIdx === idx) setEditingIdx(null);
  };
  const copyItem = (idx: number) => {
    if (!onUpdateItems) return;
    saveItems((prev) => {
      if (!prev[idx]) return prev;
      return [...prev.slice(0, idx + 1), duplicateItem(prev[idx]), ...prev.slice(idx + 1)];
    });
  };
  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-card)] rounded-2xl p-5 shadow-sm space-y-4">
      <div className="border-b border-[var(--border-card)] pb-3 flex items-center justify-between gap-2">
        <h3 className="font-heading font-extrabold text-base flex items-center gap-2 text-[var(--text-primary)]">
          <svg className="w-5 h-5 text-brand-indigo" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          <span>Technical Requirements & Drawings</span>
        </h3>
        {onAddRequirement && (
          <button
            onClick={() => setIsAddReqOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-brand-indigo/10 text-brand-indigo hover:bg-brand-indigo/20 font-bold text-xs rounded-lg transition-all duration-200 cursor-pointer bg-transparent border-0"
            type="button"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Add Requirement
          </button>
        )}
      </div>

      <div className="space-y-4">
        <div>
          <span className="block text-[10px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-1.5">
            Items ({items.length})
          </span>
          {intake && SHOW_INTAKE_REMARKS && unmatchedMissing(intake.missing ?? [], items).length > 0 && (
            <div className="flex flex-wrap gap-1 mb-2">
              {unmatchedMissing(intake.missing ?? [], items).map((m, i) => (
                <span key={i} className="px-1.5 py-px text-[10px] font-bold rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                  {m}
                </span>
              ))}
            </div>
          )}
          {items.length === 0 ? (
            (() => {
              // New-enquiry intake: fresh row + source text/photos + runner not
              // done yet (KV `ready:false`) = AI actively working → loader.
              // Anything older settles back to the plain empty copy.
              const createdMs = new Date(selectedEnquiry.createdAt).getTime();
              const isFresh = Number.isFinite(createdMs) && Date.now() - createdMs < 15 * 60 * 1000;
              const hasSource = !!(
                selectedEnquiry.description?.trim() ||
                (selectedEnquiry.imageUrls ?? []).length > 0 ||
                (selectedEnquiry.additionalRequirements ?? []).length > 0
              );
              const intakePending = !intake || (intake as any).ready === false;
              if (!redacted && isFresh && hasSource && intakePending) {
                return (
                  <AiProcessingLoader
                    title="AI reading your enquiry…"
                    subtitle="Splitting items + checking past prices — they appear here automatically"
                  />
                );
              }
              return (
                <p className="text-xs text-[var(--text-tertiary)] font-medium bg-[var(--bg-input)]/25 p-3 rounded-xl border border-[var(--border-card)]/50">
                  {redacted ? "Preparing secure view…" : "No items yet — add the first one below."}
                </p>
              );
            })()
          ) : (
            <ul className="space-y-2">
              {items.map((it, idx) => (
                <li
                  key={idx}
                  onDragOver={(e) => { if (editable && dragHasFiles(e)) { e.preventDefault(); if (dropIdx !== idx) setDropIdx(idx); } }}
                  onDragLeave={() => { if (dropIdx === idx) setDropIdx(null); }}
                  onDrop={(e) => { if (editable) handleItemDrop(idx, e); }}
                  title={editable ? "Tip: you can also drag & drop photo files onto this item" : undefined}
                  className={`text-xs md:text-sm p-3 rounded-xl border transition-colors ${dropIdx === idx ? "border-brand-indigo bg-brand-indigo/10" : "bg-[var(--bg-input)]/25 border-[var(--border-card)]/50"}`}
                >
                  {editingIdx === idx && editable ? (
                    <div className="space-y-2">
                      <textarea
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        placeholder="Item name"
                        rows={2}
                        className="w-full px-2.5 py-1.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-xs resize-y text-[var(--text-primary)]"
                      />
                      <input
                        value={draft.qty}
                        onChange={(e) => setDraft({ ...draft, qty: cleanQty(e.target.value) })}
                        placeholder="Quantity (e.g. 3 PCS)"
                        inputMode="decimal"
                        className="w-full px-2.5 py-1.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-xs text-[var(--text-primary)]"
                      />
                      <textarea
                        value={draft.spec}
                        onChange={(e) => setDraft({ ...draft, spec: e.target.value })}
                        placeholder="Specification detail"
                        rows={2}
                        className="w-full px-2.5 py-1.5 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-xs resize-y text-[var(--text-primary)]"
                      />
                      {(draft.rates ?? []).length === 0 && (
                        <ToggleSwitch
                          checked={draft.rateAvailable === true}
                          onChange={(next) => setDraft({ ...draft, rateAvailable: next, ...(next ? {} : { rateAvailableNote: undefined, rateAvailableAt: undefined }) })}
                          label="Rate available"
                        />
                      )}
                      <div className="flex gap-2">
                        <button type="button" onClick={saveEdit} className="px-3 py-1 bg-brand-indigo text-white font-bold text-[11px] rounded-lg cursor-pointer">Save</button>
                        <button type="button" onClick={() => setEditingIdx(null)} className="px-3 py-1 border border-[var(--border-card)] font-bold text-[11px] rounded-lg cursor-pointer bg-transparent text-[var(--text-primary)]">Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      {/* Open queries first — above the item and its rate (founder ask 2026-12-17). */}
                      {!redacted && (
                        <div className="mb-2 empty:hidden">
                          <ItemQueries itemIndex={idx} itemName={it.name} part="open" />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-extrabold text-[var(--text-primary)]">Item {idx + 1}{it.name ? ` — ${it.name}` : ""}</span>
                        {editable && (
                          <span className="flex items-center gap-2 flex-shrink-0">
                            {(it.rates ?? []).length === 0 && (
                              <ToggleSwitch
                                checked={it.rateAvailable === true}
                                onChange={(next) => {
                                  if (!onUpdateItems) return;
                                  saveItems((prev) => prev.map((x, i) => (i === idx
                                    ? (next
                                      ? { ...x, rateAvailable: true }
                                      : { ...x, rateAvailable: false, rateAvailableNote: undefined, rateAvailableAt: undefined })
                                    : x)));
                                }}
                                label="Rate available"
                                title="Toggle live — the procurement/management queues update instantly"
                              />
                            )}
                            <button type="button" onClick={() => startEdit(idx)} className="text-[11px] font-bold text-brand-indigo hover:opacity-80 cursor-pointer bg-transparent border-0">Edit</button>
                            <button type="button" onClick={() => copyItem(idx)} className="text-[11px] font-bold text-brand-indigo hover:opacity-80 cursor-pointer bg-transparent border-0">Duplicate</button>
                            <button type="button" onClick={() => deleteItem(idx)} className="text-[11px] font-bold text-[var(--color-danger)] hover:opacity-80 cursor-pointer bg-transparent border-0">Delete</button>
                          </span>
                        )}
                      </div>
                      {(it.rateAvailable || String((selectedEnquiry as any).rateStatus ?? "") === "sent") ? (
                        it.rateAvailable ? (
                          <div className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 text-[11px] font-extrabold">
                            Rate available{(it as any).rateAvailableNote ? ` — ${String((it as any).rateAvailableNote)}` : ""}
                          </div>
                        ) : null
                      ) : null}
                      {(it as any).notAvailable && (
                        <div className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[var(--surface-soft)] border border-[var(--border-card)] text-[var(--text-primary)] text-[11px] font-extrabold">
                          Not available{(it as any).notAvailableReason ? ` — ${String((it as any).notAvailableReason).slice(0, 80)}` : ""}
                        </div>
                      )}
                      {/* Header chip for the two things sales must not miss —
                          visible without scrolling into the rate block. */}
                      {!it.rateAvailable && !(it as any).notAvailable && (() => {
                        // Every desk paints the same brief (enquiry/brief.ts) - see
                        // the resolver header for why this is not sales-only.
                        const brief = orderBriefFor(it);
                        if (!brief) return null;
                        const diff = !!brief.spec;
                        const note = !!brief.note;
                        return (
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            {diff && (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-[11px] font-extrabold">
                                ⚠ Spec differs — order their spec
                              </span>
                            )}
                            {note && (
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold">
                                📝 Note for sales
                              </span>
                            )}
                          </span>
                        );
                      })()}
                      {(it as any).aiPending === true && (
                        <AiProcessingLoader compact />
                      )}
                      {/* KYP grounding + spec completeness — inside each item, always visible */}
                      {(() => {
                        const kypItem = (it as any).kypItem as string | undefined;
                        const kypMissing = (it as any).kypMissing as string[] | undefined;
                        const kypComplete = (it as any).kypComplete as boolean | undefined;
                        const cat = (it as any).category as string | undefined;
                        // AI required-spec flags carry the questions in SpecFlagChat /
                        // LoopCards; the legacy Missing Detail table and the
                        // append-all-questions shortcut would duplicate them.
                        const hasAiSpecFlag = allLoops(it).some((l) => l.kind === "spec" && l.origin === "ai");
                        const isUncat = !cat || cat === "Uncategorized";
                        const hasGrounding = !!kypItem || (!isUncat && !!cat);
                        if (!hasGrounding && kypComplete === undefined && !isUncat) return null;
                        // Uncategorized items still get a badge so telecaller knows manual review is needed
                        const total = Array.isArray(kypMissing) ? undefined : undefined;
                        const missingCount = Array.isArray(kypMissing) ? kypMissing.length : 0;
                        const isComplete = kypComplete === true;
                        const isIncomplete = kypComplete === false;
                        // Phase-1 split, classification still running (both arrive
                        // in the phase-2 write). Hide the Uncategorized badge
                        // meanwhile — unclassified is not unclassifiable.
                        // In-flight gate (Oct 2026 stuck-chip fix): a bare
                        // missing category does NOT mean running — manual items
                        // intake never touched would spin forever. Only rows
                        // carrying split output (verbatim) or an unprocessed
                        // aiPending flag — this item's or a sibling's — read as
                        // "classification landing shortly"; the rest truthfully
                        // show Uncategorized below.
                        const inFlight = (it as any).verbatim !== undefined
                          || (it as any).aiPending === true
                          || (Array.isArray(items) && items.some((x: any) => (x as any)?.aiPending === true));
                        const classifying = inFlight && cat === undefined && kypComplete === undefined;
                        return (
                          <div className="mt-2 rounded-xl border border-[var(--border-card)]/80 bg-[var(--bg-card)]/60 p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {!classifying && (
                              <span className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full border ${isUncat ? "bg-zinc-500/10 text-zinc-500 border-zinc-500/20" : isComplete ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25" : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25"}`}>
                                {isUncat ? "Uncategorized" : cat}
                              </span>
                              )}
                              {kypItem && !isUncat && (
                                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-brand-indigo/10 text-brand-indigo border border-brand-indigo/20">{kypItem}</span>
                              )}
                              {!isUncat && kypComplete !== undefined && (
                                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full border ${isComplete ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" : "bg-amber-500/10 text-amber-600 border-amber-500/20"}`}>
                                  {isComplete ? "Spec complete ✓" : `Needs ${missingCount} detail${missingCount === 1 ? "" : "s"}`}
                                </span>
                              )}
                              {/* Phase-1 split, classification still running: category
                                  and kypComplete both arrive in the phase-2 write.
                                  Legacy rows always carry at least a category, so
                                  this chip can never stick on old items. */}
                              {classifying && (
                                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full border bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/25 animate-pulse" title="AI split the items — catalogue match landing shortly">
                                  classifying…
                                </span>
                              )}
                              {editable && isIncomplete && Array.isArray(kypMissing) && kypMissing.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const q = (kypMissing as string[]).join("\n");
                                    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(q);
                                  }}
                                  className="ml-auto px-2 py-0.5 text-[10px] font-bold rounded-full bg-[var(--bg-input)] border border-[var(--border-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-input)]/80 cursor-pointer"
                                >
                                  Copy questions
                                </button>
                              )}
                            </div>
                            {isIncomplete && !hasAiSpecFlag && Array.isArray(kypMissing) && kypMissing.length > 0 && (
                              <div className="md-table-wrap mt-2 !my-2 !border-amber-500/20">
                                <table>
                                  <thead>
                                    <tr>
                                      <th className="!bg-amber-500/10 !text-amber-700 dark:!text-amber-300 !border-amber-500/20">Missing Detail — client se poochna hai</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(kypMissing as string[]).map((q, i) => (
                                      <tr key={i}>
                                        <td className="!text-[11px] !leading-relaxed !py-2">{q}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                            {(it as any).aiSpecRemark && (
                              <p className={`text-[11px] font-medium ${isComplete ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                                {String((it as any).aiSpecRemark)}
                              </p>
                            )}
                            {isComplete && !(it as any).aiSpecRemark && (
                              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">All required details present — price lookup enabled for this item.</p>
                            )}
                            {isUncat && (
                              <p className="text-[11px] text-[var(--text-tertiary)]">No catalogue match — ask client for a photo/sample and describe the part; price lookup will use manual spec.</p>
                            )}
                            {editable && isUncat && !(it as any).classificationMarked && onClassifyItem && Array.isArray((it as any).aiInferredProducts) && (it as any).aiInferredProducts.length > 0 && (
                              <AiInferredProducts
                                candidates={(it as any).aiInferredProducts}
                                onPick={(productId) => Promise.resolve(onClassifyItem(idx, productId))}
                              />
                            )}
                            {isIncomplete && !hasAiSpecFlag && editable && (
                              <button
                                type="button"
                                onClick={() => {
                                  const cur = it.spec ?? "";
                                  const appended = (kypMissing as string[]).join(" | ");
                                  const nextSpec = cur ? `${cur} | ${appended}` : appended;
                                  setDraft({ ...it, spec: nextSpec } as any);
                                  setEditingIdx(idx);
                                }}
                                className="text-[11px] font-bold text-brand-indigo hover:opacity-80 cursor-pointer bg-transparent border-0 p-0"
                              >
                                Fill spec → edit to answer
                              </button>
                            )}
                          </div>
                        );
                      })()}
                      {intake && (
                        <IntakeItemMeta
                          itemIndex={idx}
                          suggestions={intake.suggestions ?? []}
                          missing={missingForItem(intake.missing ?? [], it.name ?? "", idx)}
                          onAccept={onAcceptSuggestion}
                          kypComplete={(it as any).kypComplete}
                        />
                      )}
                      {/* Price gate: when spec incomplete, explain why no price card is shown */}
                      {(it as any).kypComplete === false && (!intake || (intake.suggestions ?? []).filter((s: any) => Number(s.itemIndex) === idx).length === 0) && (
                        <p className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">Complete the spec above to see price — lookup is gated on completeness.</p>
                      )}
                      {!redacted && (
                        <SpecFlagChat
                          item={it}
                          editable={!!editable}
                          onSend={({ loopId, spec: nextSpec, reply, media }) => saveItems((prev) => prev.map((x, j) => (j === idx ? {
                            ...x,
                            ...(nextSpec !== undefined ? { spec: nextSpec } : {}),
                            loopAnswer: { id: loopId, text: reply, media },
                          } : x)))}
                        />
                      )}
                      {(it as any).notAvailable && !redacted && (
                        <div className="mt-1.5 rounded-lg border border-[var(--border-card)] bg-[var(--surface-sunken)] p-2 text-[11px] leading-relaxed">
                          <p className="font-extrabold text-[var(--text-secondary)] uppercase tracking-wide text-[10px]">Not available — flagged by procurement/management</p>
                          {(it as any).notAvailableReason && (
                            <p className="mt-0.5 text-[var(--text-secondary)] whitespace-pre-wrap">{String((it as any).notAvailableReason)}</p>
                          )}
                          <p className="mt-1 text-[var(--text-tertiary)]">Sales sees this item as not available.</p>
                        </div>
                      )}

                      {!redacted && (
                        <div className="mt-1.5">
                          <LoopCards
                            item={it}
                            mode="sales"
                            onOpen={(kind, text, media) => saveItems((prev) => prev.map((x, j) => (j === idx ? { ...x, loopOpen: { kind, text, media } } : x)))}
                            onAnswer={(id, text, media) => saveItems((prev) => prev.map((x, j) => (j === idx ? { ...x, loopAnswer: { id, text, media } } : x)))}
                            onWithdraw={(id) => saveItems((prev) => prev.map((x, j) => (j === idx ? { ...x, loopWithdraw: { id } } : x)))}
                            onOpenLightbox={onOpenLightbox}
                            askKinds={[] /* retired 2026-11-20: sales asks go through per-item queries (enquiry-threads) */}
                          />
                          {/* Sales asks: on a sent estimate any item; otherwise only once management gave this item's rate, never on rate-available items (founder asks 2026-11-21). */}
                          <ItemQueries itemIndex={idx} itemName={it.name} part="actions" canAsk={salesSent || (it.finalRate !== undefined && it.finalRate !== null && !it.rateAvailable)} />
                        </div>
                      )}
                      {it.qty && <div className="text-[11px] font-bold text-[var(--text-secondary)]">Qty: {it.qty}</div>}
                      {it.spec && <p className="text-xs md:text-sm text-[var(--text-secondary)] font-medium whitespace-pre-wrap leading-relaxed mt-0.5">{it.spec}</p>}
                      {/* ORDER BRIEF (sales only) — what to actually order. Deliberately
                          NOT gated on rateStatus: it matters most AFTER the estimate is
                          sent, which is when the order is placed. Vendor identity stays
                          hidden; only the differing spec text and the note go out. */}
                      {!it.rateAvailable && !(it as any).notAvailable && (() => {
                        // Same resolver as the header chip; rendered on every desk.
                        const resolved = orderBriefFor(it);
                        if (!resolved) return null;
                        const { note, spec: diff } = resolved;
                        return (
                          <div className="mt-2 space-y-1.5">
                            {diff && (
                              <div className="rounded-lg border-2 border-amber-500/50 bg-amber-500/10 px-2.5 py-2">
                                <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">⚠ Order this spec — not the client's original</p>
                                <p className="mt-0.5 text-xs font-semibold text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">{diff}</p>
                              </div>
                            )}
                            {note && (
                              <div className="rounded-lg border-2 border-emerald-500/40 bg-emerald-500/10 px-2.5 py-2">
                                <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Note from Management — for this order</p>
                                <p className="mt-0.5 text-xs font-semibold text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">{note}</p>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                       {!it.rateAvailable && !(it as any).notAvailable && String((selectedEnquiry as any).rateStatus ?? "") !== "sent" && it.internalRates && (it.finalRate === undefined || it.finalRate === null) && (
                        <div className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-violet-500/10 border border-violet-500/30 text-violet-600 dark:text-violet-400 text-[11px] font-extrabold">
                          Handled internally — rate to follow
                        </div>
                      )}
                      {it.expectedRate !== undefined && it.expectedRate !== null && (
                        <div className="mt-1.5 rounded-lg border border-sky-500/20 bg-sky-500/5 px-2.5 py-2">
                          <p className="text-[11px] font-extrabold text-sky-600 dark:text-sky-400">
                            🎯 Client expects: ₹{Number(it.expectedRate).toLocaleString("en-IN")}
                          </p>
                          {it.expectedNote && (
                            <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed mt-0.5">{it.expectedNote}</p>
                          )}
                        </div>
                      )}
                                              {(() => {
                        if (it.rateAvailable || (it as any).notAvailable) return null; // rate available / not available overrides — hide stored final/notes (state kept hidden in D1, restored when toggled off)
                        const selIdx = (it as any)?.selectedRateIdx;
                        const selRate = (it.rates ?? []).find((r) => (r as any).selected === true)
                          ?? (typeof selIdx === "number" ? (it.rates ?? [])[selIdx] : undefined)
                          ?? (it.rates ?? []).find((r) => it.selectedVendor && r.vendor === it.selectedVendor);
                        const hasRate = it.finalRate !== undefined && it.finalRate !== null;
                        const refs = selRate?.references ?? [];
                        const refImages = refs.filter((m) => m.type !== "video" && m.type !== "pdf").map((m) => m.url).filter(Boolean);
                        // Management-shared alternates (same vendor, two makes): every
                        // shared row except the exact quoted one above.
                        const alts = (it.rates ?? []).filter((r) => r !== selRate && (r as any)?.sharedWithSales === true);
                        // The note now lives in the visible ORDER BRIEF above —
                        // keeping it here too would print it twice.
                        const hasContent = hasRate || refs.length > 0;
                        if (!hasContent) return null;
                        return (
                          <div className="mt-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-2 space-y-1.5">
                            {hasRate && (
                              <p className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                                {it.internalRates ? "Rate available internally" : "Rate Received"}: ₹{Number(it.finalRate).toLocaleString("en-IN")}
                                {/* Management's unit wins; with no override sales keeps
                                    the decided quote's own size (today's default). */}
                                {(it as any).rateUnit
                                  ? ` · Unit: ${String((it as any).rateUnit).slice(0, 24)}`
                                  : (selRate as any)?.size ? ` · Size: ${String((selRate as any).size).slice(0, 60)}` : ""}
                                {/* Management's customer discount is Sales-facing too
                                    (founder ask 2026-12-17): show list → discount → net,
                                    never the net alone. */}
                                {(() => {
                                  const fd = Number((it as any).finalDiscountPercent) || 0;
                                  if (!fd) return "";
                                  const net = Number(it.finalRate) || 0;
                                  return ` · ${fd}% off (list ₹${listRateFromNet(net, fd).toLocaleString("en-IN")})`;
                                })()}
                              </p>
                            )}
                            {refs.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {refs.map((m, mi) => (
                                  m.type === "video" ? (
                                    <video key={mi} src={m.url} controls preload="metadata" className="w-24 h-14 rounded-lg object-cover border border-[var(--border-card)] bg-black" />
                                  ) : m.type === "pdf" ? (
                                    <a key={mi} href={m.url} download={`reference-${mi + 1}.pdf`}
                                       className="px-2 py-1.5 rounded-lg border border-[var(--border-card)] bg-red-500/10 hover:bg-red-500/20 transition-colors text-[10px] font-bold text-[var(--text-primary)] truncate max-w-[10rem]">
                                      Reference PDF
                                    </a>
                                  ) : (
                                    <img key={mi} src={m.url} alt={`Vendor reference ${mi + 1}`}
                                       className="w-14 h-14 rounded-lg object-cover border border-[var(--border-card)] cursor-zoom-in"
                                       onClick={() => onOpenLightbox(m.url, refImages.length > 0 ? refImages : [m.url], Math.max(0, refImages.indexOf(m.url)))} />
                                  )
                                ))}
                              </div>
                            )}
                            {/* Management-shared alternates (same vendor, two makes). Query
                                asks + answers live in LoopCards above — this block only
                                shows the quoted alternates. */}
                            {(hasRate || openLoops(it, 'query').length > 0) && alts.length > 0 && (
                              <div className="pt-1.5 mt-1 border-t border-emerald-500/10 space-y-1">
                                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">
                                  Alternate option{alts.length === 1 ? "" : "s"} — quoted rate above stays default
                                </p>
                                {alts.map((a, ai) => {
                                  const altFinal = (a as any)?.sharedFinalRate !== undefined && (a as any)?.sharedFinalRate !== null
                                    ? Number((a as any).sharedFinalRate) : Number(a.rate);
                                  const altDiscount = Number((it as any).finalDiscountPercent) || 0;
                                  return (
                                  <div key={ai} className="space-y-0.5">
                                    <p className="text-[11px] font-bold text-[var(--text-primary)]">
                                      Alternate option {ai + 1} · <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">₹{altFinal.toLocaleString("en-IN")}</span>{altDiscount > 0 ? ` · ${altDiscount}% off (list ₹${listRateFromNet(altFinal, altDiscount).toLocaleString("en-IN")})` : ""}{(a as any)?.size ? ` · ${String((a as any).size).slice(0, 60)}` : ""}
                                    </p>
                                    {(a as any)?.salesNote && (
                                      <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">{String((a as any).salesNote)}</p>
                                    )}
                                  </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {!it.rateAvailable && !(it as any).notAvailable && String((selectedEnquiry as any).rateStatus ?? "") !== "sent" && mode !== "none" && ((it.rates ?? []).length > 0 || ratesEditable) && (
                        <div className="mt-2 space-y-1.5">
                          {(it.rates ?? []).map((r, ri) => (
                            <div key={ri} className="rounded-lg border border-[var(--border-card)]/60 p-2 space-y-1">
                              <div className="flex items-center gap-2 text-[11px]">
                                <span className="font-bold text-[var(--text-primary)] break-words flex-1">{r.vendor}{(r as any)?.size ? <span className="font-semibold text-[var(--text-secondary)]"> · {String((r as any).size).slice(0, 60)}</span> : ""}</span>
                                {r.specSame === false && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide bg-amber-500/10 text-amber-500 border border-amber-500/30 flex-shrink-0">Spec differs</span>
                                )}
                                <span className="font-mono text-[var(--text-secondary)] whitespace-nowrap">₹{Number(r.rate).toLocaleString("en-IN")}</span>
                                {ratesEditable && (
                                  <button type="button" onClick={() => removeItemRate(idx, ri)}
                                    className="text-[var(--color-danger)] hover:opacity-80 font-bold cursor-pointer bg-transparent border-0 flex-shrink-0">×</button>
                                )}
                              </div>
                              {r.description && (
                                <p className="text-[10px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">{r.description}</p>
                              )}
                              {r.specSame === false && r.specDiff && (
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 whitespace-pre-wrap leading-relaxed">
                                  <span className="font-bold">Their spec: </span>{r.specDiff}
                                </p>
                              )}
                            </div>
                          ))}
                          {ratesEditable && (
                            <div className="space-y-1.5 pt-1 rounded-lg border border-dashed border-[var(--border-card)] p-2">
                              <textarea
                                value={rateDrafts[idx]?.vendor ?? ""}
                                onChange={(e) => patchRateDraft(idx, { vendor: e.target.value })}
                                placeholder="Vendor name & address…"
                                rows={2}
                                className="w-full px-2.5 py-2 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-xs resize-y text-[var(--text-primary)]"
                              />
                              <textarea
                                value={rateDrafts[idx]?.description ?? ""}
                                onChange={(e) => patchRateDraft(idx, { description: e.target.value })}
                                placeholder="Vendor description — contact person, terms, delivery…"
                                rows={2}
                                className="w-full px-2.5 py-2 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-xs resize-y text-[var(--text-primary)]"
                              />
                              <div className="flex flex-wrap items-center gap-1.5">
                                <input
                                  value={rateDrafts[idx]?.rate ?? ""}
                                  onChange={(e) => patchRateDraft(idx, { rate: e.target.value })}
                                  placeholder="Rate ₹"
                                  inputMode="decimal"
                                  className="flex-1 min-w-[7rem] px-2.5 py-2 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-xs text-[var(--text-primary)]"
                                />
                                <input
                                  value={rateDrafts[idx]?.size ?? ""}
                                  onChange={(e) => patchRateDraft(idx, { size: e.target.value.slice(0, 120) })}
                                  placeholder="Size"
                                  title="This vendor's quoted size"
                                  className="w-24 flex-shrink-0 px-2.5 py-2 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg outline-none focus:border-brand-indigo text-xs text-[var(--text-primary)]"
                                />
                                <div className="inline-flex flex-shrink-0 rounded-lg border border-[var(--border-card)] overflow-hidden text-[11px] font-bold" role="group" aria-label="Vendor spec compared with item spec">
                                  <button type="button"
                                    aria-pressed={(rateDrafts[idx]?.specMode ?? "same") === "same"}
                                    onClick={() => patchRateDraft(idx, { specMode: "same" })}
                                    className={`px-2.5 py-2 cursor-pointer border-0 whitespace-nowrap select-none ${((rateDrafts[idx]?.specMode ?? "same") === "same") ? "bg-brand-indigo text-white" : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
                                    Spec same
                                  </button>
                                  <button type="button"
                                    aria-pressed={(rateDrafts[idx]?.specMode ?? "same") === "diff"}
                                    onClick={() => patchRateDraft(idx, { specMode: "diff" })}
                                    className={`px-2.5 py-2 cursor-pointer border-0 whitespace-nowrap select-none ${((rateDrafts[idx]?.specMode ?? "same") === "diff") ? "bg-amber-500 text-white" : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
                                    Spec different
                                  </button>
                                </div>
                                <button type="button" onClick={() => addItemRate(idx)}
                                  className="flex-shrink-0 px-3 py-2 bg-brand-indigo/10 text-brand-indigo hover:bg-brand-indigo/20 font-bold text-[11px] rounded-lg cursor-pointer border-0 whitespace-nowrap">
                                  Add rate
                                </button>
                              </div>
                              {(rateDrafts[idx]?.specMode ?? "same") === "diff" && (
                                <textarea
                                  value={rateDrafts[idx]?.specDiff ?? ""}
                                  onChange={(e) => patchRateDraft(idx, { specDiff: e.target.value })}
                                  placeholder="Log the vendor's differing spec here…"
                                  rows={2}
                                  className="w-full px-2.5 py-2 bg-amber-500/5 border border-amber-500/30 rounded-lg outline-none focus:border-amber-500 text-xs resize-y text-[var(--text-primary)]"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      {(it.media ?? []).length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {(it.media ?? []).map((m, mi) => (
                            m.type === "video" ? (
                              <div key={mi} className="relative flex-shrink-0">
                                <video
                                  src={m.url}
                                  controls
                                  preload="metadata"
                                  className="w-32 h-20 rounded-lg object-cover border border-[var(--border-card)] bg-black"
                                />
                                {editable && (
                                  <button type="button" onClick={() => removeItemMedia(idx, mi)}
                                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/70 text-white text-[10px] font-bold cursor-pointer border border-white/20">×</button>
                                )}
                              </div>
                            ) : m.type === "pdf" ? (
                              <div key={mi} className="relative flex-shrink-0 group">
                                <a
                                  href={m.url}
                                  download={m.name || `item-${idx + 1}-doc-${mi + 1}.pdf`}
                                  title={m.name || "PDF document"}
                                  className="flex items-center gap-1.5 max-w-[12rem] px-2.5 py-2 rounded-lg border border-[var(--border-card)] bg-red-500/10 hover:bg-red-500/20 transition-colors cursor-pointer"
                                >
                                  <svg className="w-5 h-5 text-red-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
                                  </svg>
                                  <span className="text-[10px] font-bold text-[var(--text-primary)] truncate">{m.name || "PDF"}</span>
                                </a>
                                {editable && (
                                  <button type="button" onClick={() => removeItemMedia(idx, mi)}
                                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/70 text-white text-[10px] font-bold cursor-pointer border border-white/20">×</button>
                                )}
                              </div>
                            ) : (
                              <div key={mi} className="relative flex-shrink-0 group">
                                <img
                                  src={m.url}
                                  alt={`Item ${idx + 1} photo ${mi + 1}`}
                                  className="w-16 h-16 rounded-lg object-cover border border-[var(--border-card)] cursor-zoom-in"
                                  onClick={() => openItemMedia(idx, m.url)}
                                />
                                {editable && (
                                  <button type="button" onClick={() => removeItemMedia(idx, mi)}
                                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/70 text-white text-[10px] font-bold cursor-pointer border border-white/20">×</button>
                                )}
                              </div>
                            )
                          ))}
                        </div>
                      )}

                      {editable && (
                        <label className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-brand-indigo hover:opacity-80 cursor-pointer">
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          Add attachment
                          <input type="file" multiple accept="image/*,video/*,.pdf,application/pdf" className="hidden"
                            onChange={(e) => { addItemMedia(idx, e.target.files); e.target.value = ""; }} />
                        </label>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {mediaError && (
            <p className="mt-2 text-[11px] font-semibold text-[var(--color-danger)]">{mediaError}</p>
          )}
          {rateError && (
            <p className="mt-2 text-[11px] font-bold text-red-500">{rateError}</p>
          )}
        </div>

        {selectedEnquiry.additionalRequirements && selectedEnquiry.additionalRequirements.length > 0 && (          <div>
            <span className="block text-[10px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-1.5">
              Additional Requirements ({selectedEnquiry.additionalRequirements.length})
            </span>
            <ul className="space-y-2">
              {selectedEnquiry.additionalRequirements.map((req, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs md:text-sm text-[var(--text-secondary)] font-medium bg-[var(--bg-input)]/25 p-2.5 rounded-lg border border-[var(--border-card)]/50">
                  {req.imageUrl && (
                    <img
                      src={req.imageUrl}
                      alt="Requirement attachment"
                      className="w-14 h-14 md:w-16 md:h-16 rounded-lg object-cover border border-[var(--border-card)] cursor-zoom-in flex-shrink-0"
                      onClick={() => onOpenLightbox(req.imageUrl!, selectedEnquiry.additionalRequirements!.map((r) => r.imageUrl!).filter(Boolean), 0)}
                    />
                  )}
                  <span className="pt-1">{req.text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {selectedEnquiry.imageUrls && selectedEnquiry.imageUrls.length > 0 && (
          <div>
            <span className="block text-[10px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider mb-2">Technical Drawings & Photos ({selectedEnquiry.imageUrls.length})</span>
            <div className="flex flex-wrap gap-3">
              {/* Render Image 1 */}
              <div 
                className="relative w-32 h-32 md:w-36 md:h-36 rounded-xl overflow-hidden border border-[var(--border-card)] group cursor-zoom-in bg-zinc-50/5 dark:bg-zinc-900/5 dark:bg-white/5 flex-shrink-0"
                onClick={() => onOpenLightbox(selectedEnquiry.imageUrls![0], selectedEnquiry.imageUrls, 0)}
              >
                <img 
                  src={selectedEnquiry.imageUrls[0]} 
                  alt="Technical drawing 1" 
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200" 
                />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 flex items-center justify-center transition-all duration-200">
                  <svg className="w-5 h-5 text-zinc-900 dark:text-white opacity-0 group-hover:opacity-100 transition-opacity duration-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </div>
              </div>

              {/* Render Image 2 */}
              {selectedEnquiry.imageUrls.length > 1 && (
                <div 
                  className="relative w-32 h-32 md:w-36 md:h-36 rounded-xl overflow-hidden border border-[var(--border-card)] group cursor-zoom-in bg-zinc-50/5 dark:bg-zinc-900/5 dark:bg-white/5 flex-shrink-0"
                  onClick={() => onOpenLightbox(selectedEnquiry.imageUrls![1], selectedEnquiry.imageUrls, 1)}
                >
                  <img 
                    src={selectedEnquiry.imageUrls[1]} 
                    alt="Technical drawing 2" 
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200" 
                  />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 flex items-center justify-center transition-all duration-200">
                    <svg className="w-5 h-5 text-zinc-900 dark:text-white opacity-0 group-hover:opacity-100 transition-opacity duration-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                  </div>
                </div>
              )}

              {/* Render Image 3 (or more with overlay) */}
              {selectedEnquiry.imageUrls.length > 2 && (
                <div 
                  className="relative w-32 h-32 md:w-36 md:h-36 rounded-xl overflow-hidden border border-[var(--border-card)] group cursor-zoom-in bg-zinc-50/5 dark:bg-zinc-900/5 dark:bg-white/5 flex-shrink-0"
                  onClick={() => onOpenLightbox(selectedEnquiry.imageUrls![2], selectedEnquiry.imageUrls, 2)}
                >
                  <img 
                    src={selectedEnquiry.imageUrls[2]} 
                    alt="Technical drawing 3" 
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200" 
                  />
                  {selectedEnquiry.imageUrls.length > 3 ? (
                    /* Instagram-style overlay showing remaining images count */
                    <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center text-zinc-900 dark:text-white transition-all duration-200 group-hover:bg-black/50 select-none">
                      <span className="text-xl font-extrabold tracking-tight">+{selectedEnquiry.imageUrls.length - 3}</span>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mt-0.5">drawings</span>
                    </div>
                  ) : (
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 flex items-center justify-center transition-all duration-200">
                      <svg className="w-5 h-5 text-zinc-900 dark:text-white opacity-0 group-hover:opacity-100 transition-opacity duration-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {onAddRequirement && (
        <AdditionalRequirementModal
          isOpen={isAddReqOpen}
          onClose={() => setIsAddReqOpen(false)}
          onSave={({ text, images }) => {
            onAddRequirement(text, images);
            setIsAddReqOpen(false);
          }}
        />
      )}
    </div>
  );
}
