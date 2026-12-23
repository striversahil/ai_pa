"use client";

import { decisionSeed, useDraftsFollowLines, withSeedDecision, type DecisionSeed } from "./management-rates-panel/drafts";
import { SaveConflict } from "../enquiry/item-base";
import { useState, useEffect, useRef } from "react";
import type { EnquiryItem, EnquiryItemRate, EnquiryMedia } from "@/types";
import { parseMoneyInput, parseSignedMoneyInput, historyDateChip } from "@/types";
import { RATE_STATUS_LABEL, fmtINR, ceil5, finalRound, shareKey, rowFinalFromDraft, sharedDraftsFromItems, listRateFromNet, round2, vendorDiscountOf, type RowPriceDraft } from "@/enquiry/pricing";
import { isOpenSpecFlag, isSpecDraftPendingManagement, isSpecForwardedToSales } from "@/enquiry/queue";
import LoopCards from "@/components/LoopCards";
import { ItemMediaStrip } from "@/components/EnquiryMediaStrip";
import ItemQueries from "@/components/enquiry-threads/ItemQueries";
import ItemPriceFacts from "@/components/management-rates-panel/ItemPriceFacts";
import { enquiryStage } from "@/enquiry/stage";
import KnownRatesPicker from "@/components/KnownRatesPicker";
import type { KnownRateRow as KnownPick } from "@/enquiry/api";
import { openLoops } from "@/enquiry/loops";
import Lightbox from "@/components/Lightbox";
import { SpecPara } from "@/components/management-review/CaptureDisclosure";
import SalesClarification from "./management-rates-panel/SalesClarification";
import SalesExtras, { StepLabel } from "./management-rates-panel/SalesExtras";
import SharedRatePrice from "./management-rates-panel/SharedRatePrice";
import FixSpecDraft from "./management-rates-panel/FixSpecDraft";
import { hasPositiveVendorRate, isZeroOnlyItem, markRateAvailableItem } from "./management-rates-panel/zero-rate";
import type { ManagementRatesPanelProps, MarkupMode } from "./management-rates-panel/types";

// Re-exported from @/enquiry/pricing (single home for pricing math); kept
// here so existing imports keep working.
export { RATE_STATUS_LABEL, fmtINR, ceil5 };

/** Root-only rate review: vendor rates per item, markup decision, finalize.
 *  Finalize PATCHes items + rateStatus='finalized'; the live event pushes the
 *  updated rates to Sales automatically (same useLiveQuery subscription). */
export default function ManagementRatesPanel({ enquiry, onSave, itemFilter, closedSummary = true, captureLeadNo = "" }: ManagementRatesPanelProps) {
  const baseItems = Array.isArray(enquiry.items) ? enquiry.items : [];
  // Staged Product Line imports: known rates appended locally per item until
  // Save/Finalize commits them through buildItems — same gates, same stamps,
  // never a second save path. Selection follows the appended row so one
  // click both inserts and decides (margin stays editable).
  const [stagedRates, setStagedRates] = useState<Record<number, EnquiryItemRate[]>>({});
  const [showKnown, setShowKnown] = useState<Record<number, boolean>>({});
  const items = baseItems.map((it, i) => {
    const extra = stagedRates[i];
    if (!extra?.length) return it;
    return {
      ...it,
      rates: [...(it.rates ?? []), ...extra],
      loopOpen: (it as any).loopOpen ?? { kind: "note", text: `Quote imported from Product Line · ${it.name || "item"}` },
    } as EnquiryItem;
  });
  // Selected vendor per item, keyed by RATE ROW INDEX (not vendor name):
  // procurement often adds two quotes from the same vendor (two makes /
  // models), and name-keyed selection always resolved to the first match,
  // making the second row unselectable.
  const [sel, setSel] = useState<Record<number, number>>({});
  const [modes, setModes] = useState<Record<number, MarkupMode>>({});
  const [pctInputs, setPctInputs] = useState<Record<number, string>>({});
  const [finalInputs, setFinalInputs] = useState<Record<number, string>>({});
  const [discountInputs, setDiscountInputs] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedTick, setSavedTick] = useState(false);
  // Rate-requests back to procurement (incorrect quote / different vendor
  // needed): per-item note overrides applied at save time.
  const [reqOpen, setReqOpen] = useState<number | null>(null);
  const [reqNote, setReqNote] = useState("");
  const [flagBusy, setFlagBusy] = useState(false);
  // Per-item forwardable note: procurement's salesNote for the selected vendor,
  // editable by founder before finalizing (forwarded to sales with finalRate).
  const [salesNotes, setSalesNotes] = useState<Record<number, string>>({});
  // Sales-facing unit of the item's final rate ("pc", "mtr", "kg"). The
  // decided quote's own size is the automatic default; this is Management's
  // overwrite, served to sales with the rate (founder 2026-12-03).
  const [rateUnits, setRateUnits] = useState<Record<number, string>>({});
  // Share-with-sales toggles (founder clicks only — unstaged rows fall back
  // to the stored flag at save, so live procurement edits never silently
  // unshare). Keyed vendor+rate so appended/dropped rows can't shift them.
  const [shareToggled, setShareToggled] = useState<Record<string, boolean>>({});
  // Per-alternate sales price draft, keyed item|row. Each shared quote may use
  // its own margin % or its own Final ₹ (founder ask 2026-12-17).
  const [sharedInputs, setSharedInputs] = useState<Record<string, RowPriceDraft>>({});
  // shareKey (vendor+rate identity) lives in @/enquiry/pricing.
  // Founder override on committed (finalized/sent) items: sales keeps the
  // previous rate until a revision is saved — revise unlocks one item at a
  // time, late quotes never auto-clear.
  const [revise, setRevise] = useState<Record<number, boolean>>({});
  const [notAvailableOpen, setNotAvailableOpen] = useState<number | null>(null);
  const [notAvailableReason, setNotAvailableReason] = useState("");
  const quoteStage = enquiryStage(enquiry) === "quote";
  // Decided-rates summary: open by default in Quote Stage so management sees
  // closed / decision-made lines first; collapsed elsewhere.
  const [showClosed, setShowClosed] = useState(quoteStage);
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  const openLightbox = (url: string, list?: string[], idx?: number) => {
    const images = Array.isArray(list) && list.length > 0 ? list.filter(Boolean) : [url].filter(Boolean);
    if (!images.length) return;
    const index = typeof idx === "number" && images[idx] ? idx : Math.max(0, images.indexOf(url));
    setLightbox({ images, index });
  };

  // The stored decisions the drafts below were filled from (drafts.ts).
  const seedRef = useRef<DecisionSeed>({});
  const [reseed, setReseed] = useState<string[]>([]);
  const lineOf = (it: EnquiryItem) => String((it as any).lineId ?? "");
  const draftsFor = (only?: string[]) => {
    const s: Record<number, number> = {};
    const m: Record<number, MarkupMode> = {};
    const p: Record<number, string> = {};
    const f: Record<number, string> = {};
    const d: Record<number, string> = {};
    const sn: Record<number, string> = {};
    const ru: Record<number, string> = {};
    items.forEach((it, i) => {
      if (only && !only.includes(lineOf(it))) return;
      // Stored vendor NAME resolves to its first matching row (backwards
      // compatible); a deleted vendor leaves the item unselected to pick fresh.
      if (it.selectedVendor) {
        const k = (it.rates ?? []).findIndex((r) => r.vendor === it.selectedVendor);
        if (k >= 0) s[i] = k;
      }
      // Auto-select when only one vendor rate exists — faster processing, no extra click.
      // Resolved flags don't block (audit trail only).
      else if (!isOpenSpecFlag(it) && !it.rateAvailable && (it.rates ?? []).length === 1) s[i] = 0;
      // Margin % is stored over the vendor rate; discount is disclosure-only.
      const rate = (it.rates ?? []).find((r) => r.vendor === (it.selectedVendor ?? ""))?.rate;
      const disc = (it as any).finalDiscountPercent;
      const base = rate;
      if (it.markup !== undefined && it.markup !== null && base) {
        const pct = (Number(it.markup) / base) * 100;
        if (Number.isFinite(pct)) p[i] = String(Math.round(pct * 100) / 100);
      }
      if (it.finalRate !== undefined && it.finalRate !== null) {
        f[i] = String(it.finalRate);
        // A stored positive final on a line with NO positive vendor quote
        // (direct final, or a legacy ₹0 vendor row) reopens in Final ₹ mode
        // so it keeps computing as decided — never as a markup over ₹0.
        if (!hasPositiveVendorRate(it)) m[i] = "final";
      }
      if (disc !== undefined && disc !== null && String(disc).trim() !== "" && Number(disc) !== 0) {
        d[i] = String(disc);
        // A customer discount is disclosure-only: it forces Final ₹ mode and
        // never discounts the vendor base or feeds markup math.
        if (Number(disc) > 0) m[i] = "final";
      }
      const selRate: any = (it.rates ?? []).find((r: any) => r.vendor === (it.selectedVendor ?? ""));
      if (selRate?.salesNote) sn[i] = String(selRate.salesNote);
      if ((it as any).rateUnit) ru[i] = String((it as any).rateUnit);
    });
    return { s, m, p, f, d, sn, ru };
  };

  useEffect(() => {
    const { s, m, p, f, d, sn, ru } = draftsFor();
    seedRef.current = decisionSeed(baseItems);
    setSel(s);
    setModes(m);
    setPctInputs(p);
    setFinalInputs(f);
    setDiscountInputs(d);
    setSalesNotes(sn);
    setRateUnits(ru);
    setReqOpen(null);
    setReqNote("");
    setRevise({});
    setStagedRates({});
    setShowKnown({});
    setSharedInputs(sharedDraftsFromItems(items));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enquiry.id]);

  // A refused save: show the latest decision on the lines that clashed, keep
  // everything typed on the others.
  useEffect(() => {
    if (reseed.length === 0) return;
    const { s, m, p, f, d, sn, ru } = draftsFor(reseed);
    const slots = new Set(items.flatMap((it, i) => (reseed.includes(lineOf(it)) ? [String(i)] : [])));
    const put = <T,>(set: React.Dispatch<React.SetStateAction<Record<number, T>>>, next: Record<number, T>) =>
      set((prev) => ({ ...Object.fromEntries(Object.entries(prev).filter(([k]) => !slots.has(k))), ...next }));
    put(setSel, s); put(setModes, m); put(setPctInputs, p); put(setFinalInputs, f);
    put(setDiscountInputs, d); put(setSalesNotes, sn); put(setRateUnits, ru);
    seedRef.current = { ...seedRef.current, ...decisionSeed(baseItems.filter((it) => reseed.includes(lineOf(it)))) };
    setReseed([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reseed]);
  useDraftsFollowLines(enquiry.id, baseItems, [
    setStagedRates, setShowKnown, setSel, setModes, setPctInputs, setFinalInputs, setDiscountInputs, setSalesNotes, setRateUnits, setRevise,
  ], () => { setReqOpen(null); setSharedInputs(sharedDraftsFromItems(items)); });

  const finalized = enquiry.rateStatus === "finalized";
  // Sent to client = committed quotes: fully locked, like finalized.
  const sent = enquiry.rateStatus === "sent";
  const locked = finalized || sent;
  // Founder revising a committed enquiry: any item in revise mode re-enables
  // Save/Finalize even while `locked` — sales keeps the old rate until save.
  const revisingLocked = locked && Object.values(revise).some(Boolean);
  // Late-added items on a committed enquiry were never decided (no finalRate)
  // — they must stay editable + savable even while the rest of the row is
  // locked. Resolved flags don't block (audit trail only).
  const hasUndecidedInLocked =
    locked && items.some((it) => !isOpenSpecFlag(it) && !it.rateAvailable && !(it as any).notAvailable && !(Number(it.finalRate) > 0));
  const canSaveLocked = revisingLocked || hasUndecidedInLocked;

  // Live auto-select single-rate items (procurement just added the only quote while the panel is open)
  useEffect(() => {
    if (locked && !canSaveLocked) return;
    const patch: Record<number, number> = {};
    let changed = false;
    items.forEach((it, i) => {
      if (sel[i] !== undefined || it.selectedVendor) return;
      if (isOpenSpecFlag(it) || it.rateAvailable || (it as any).notAvailable) return;
      if ((it.rates ?? []).length === 1) {
        patch[i] = 0;
        changed = true;
      }
    });
    if (changed) setSel((prev) => ({ ...prev, ...patch }));
  }, [items, locked, sel]);
  // Rate-available / not-available items skip the loop entirely: never shown, never touched,
  // never counted here (same rule as the pending queue predicate).
  // Resolved flags count as actionable (audit trail only).
  const actionableCount = items.filter((it) => !isOpenSpecFlag(it) && !it.rateAvailable && !(it as any).notAvailable).length;

  // Selected rate ROW for item i: explicit index first, else the stored
  // vendor name's first match (backwards compatible). Every consumer
  // (radio, compute, note box, save) resolves through here so duplicate
  // vendor names stay independently selectable.
  const selRateIdx = (i: number, it: EnquiryItem): number | undefined => {
    const rates = it.rates ?? [];
    const s = sel[i];
    if (s !== undefined) return s >= 0 && s < rates.length ? s : undefined;
    if (!it.selectedVendor) return undefined;
    const k = rates.findIndex((r) => r.vendor === it.selectedVendor);
    return k >= 0 ? k : undefined;
  };
  // A row is sales-visible when toggled on, else when the stored flag says
  // so (live procurement edits never silently unshare).
  const rowShared = (i: number, r: any): boolean =>
    shareToggled[shareKey(i, r)] === true
    || (shareToggled[shareKey(i, r)] === undefined && (r as any)?.sharedWithSales === true);
  // All sales-visible row indices (selected row always included).
  const sharedRows = (i: number, it: EnquiryItem): number[] => {
    const ri = selRateIdx(i, it);
    return (it.rates ?? []).map((r: any, k: number) => ({ r, k }))
      .filter(({ r, k }) => k === ri || rowShared(i, r))
      .map(({ k }) => k);
  };
  // The item's margin %: typed input, else stored-markup-derived. Signed —
  // net/below-cost rates carry a negative margin (final below vendor cost).
  const resolvePct = (i: number, it: EnquiryItem): number | null => {
    const raw = pctInputs[i];
    if (raw !== undefined && raw.trim() !== "") return parseSignedMoneyInput(raw);
    const ri = selRateIdx(i, it);
    const rate = ri === undefined ? undefined : (it.rates ?? [])[ri]?.rate;
    // Margin is always over the real vendor rate — the customer discount is disclosure-only.
    if (it.markup !== undefined && it.markup !== null && rate) {
      const p = (Number(it.markup) / rate) * 100;
      return Number.isFinite(p) ? p : null;
    }
    return null;
  };
  // Per-alternate price draft. The selected row still prices through the item
// controls; every other shared row prices independently (its own % or ₹).
  const rowDraft = (i: number, r: EnquiryItemRate): RowPriceDraft | undefined => sharedInputs[shareKey(i, r)];
  const setRowDraft = (i: number, r: EnquiryItemRate, next: RowPriceDraft): void =>
    setSharedInputs((prev) => ({ ...prev, [shareKey(i, r)]: next }));
  const rowFinal = (i: number, it: EnquiryItem, k: number): number | undefined => {
    const ri = selRateIdx(i, it);
    if (k === ri) {
      const f = computeItem(i, it)?.finalRate;
      return f !== undefined && f > 0 ? f : undefined;
    }
    const r = (it.rates ?? [])[k];
    if (!r || !rowShared(i, r)) return undefined;
    const discount = discountFor(i, it);
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) return undefined;
    const f = rowFinalFromDraft(Number(r.rate), discount, rowDraft(i, r), resolvePct(i, it)) ?? undefined;
    return f !== undefined && f > 0 ? f : undefined;
  };

  const discountFor = (i: number, it: EnquiryItem): number => {
    const raw = discountInputs[i];
    if (raw !== undefined) {
      if (raw.trim() === "") return 0;
      const n = Number(raw.trim());
      if (Number.isFinite(n) && n >= 0 && n <= 100) return n;
      return NaN;
    }
    const stored = (it as any).finalDiscountPercent;
    if (stored !== undefined && stored !== null && stored !== "") {
      const n = Number(stored);
      if (Number.isFinite(n) && n >= 0 && n <= 100) return n;
    }
    return 0;
  };

  const focusFinalInput = (i: number): void => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`mgmt-final-${enquiry.id}-${i}`);
      if (el instanceof HTMLInputElement) el.focus();
    });
  };

  /** Customer discount is disclosure-only: writing one snaps the row to the
   *  mandatory Final ₹ input and never discounts the vendor base. */
  const changeDiscount = (i: number, value: string): void => {
    setDiscountInputs((prev) => ({ ...prev, [i]: value }));
    const raw = value.trim();
    const n = raw === "" ? 0 : Number(raw);
    if (Number.isFinite(n) && n > 0) {
      setModes((prev) => ({ ...prev, [i]: "final" }));
      focusFinalInput(i);
    }
  };

  /** Effective { markup, finalRate } for item i under its current mode.
   *  The customer discount is disclosure-only: it never discounts the vendor
   *  base. When a discount is entered the mode is always Final ₹ and an
   *  explicit positive final price is mandatory.
   *    percent: final = finalRound(rate * (1 + markup%/100))
   *    final:   final = finalRound(typed/stored final)
   *  finalRound = ceil5 >=100, rupee-round <100. Null when nothing entered
   *  and nothing stored (preserve as-is). */
  const computeItem = (i: number, it: EnquiryItem): { markup: number; finalRate: number; unrounded: number; discount: number } | null => {
    const ri = selRateIdx(i, it);
    const rate = ri === undefined ? undefined : (it.rates ?? [])[ri]?.rate;
    const discount = discountFor(i, it);
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) return null;
    const base = rate !== undefined ? rate : undefined;
    const mode: MarkupMode = discount > 0 ? "final" : (modes[i] ?? "percent");
    if (mode === "final") {
      const raw = finalInputs[i];
      const f = raw !== undefined && raw.trim() !== ""
        ? parseMoneyInput(raw)
        : (it.finalRate !== undefined && it.finalRate !== null ? Number(it.finalRate) : NaN);
      // ₹0 / negative final price is not allowed (founder ask 2026-12-18).
      if (f === null || !Number.isFinite(f) || f <= 0) return null;
      const final = finalRound(f);
      const markup = base !== undefined ? final - base : final;
      return { markup, finalRate: final, unrounded: f, discount };
    }
    const p = resolvePct(i, it);
    if (p === null || !Number.isFinite(p) || base === undefined || base <= 0) return null;
    const unrounded = base * (1 + p / 100);
    const final = finalRound(unrounded);
    if (!(final > 0)) return null;
    return { markup: final - base, finalRate: final, unrounded, discount };
  };

  // Partial-decision completeness: every loop item (correct spec, rate not
  // already available) needs a vendor + markup/final before the enquiry may
  // be finalized. Decided items (stored or freshly entered) count — so a
  // partial "Save rates" is progress, and Finalize unlocks only at 100%.
  const actionableIdx = items
    .map((it, i) => ({ it, i }))
    .filter(({ it }) => !it.rateAvailable && !(it as any).notAvailable)
    .map(({ i }) => i);
  const decidedCount = actionableIdx.filter((i) => computeItem(i, items[i]) !== null).length;
  const allDecided = actionableIdx.length > 0 && decidedCount === actionableIdx.length;
  // Flagged (open spec record) items stay decidable — "rates remain actionable" —
  // so a flagged-only row with a decision must still offer Save/Finalize.
  // Only a row with nothing actionable AND nothing decided is unsavable
  // (all rate-available / not-available bypasses).
  const hasSavable = actionableCount > 0 || decidedCount > 0;
  // Customer discount is disclosure-only, so Final ₹ is mandatory whenever one
  // is entered. Saving is blocked until the required price exists.
  const discountValidationError = (() => {
    for (const i of actionableIdx) {
      const d = discountFor(i, items[i]);
      if (!Number.isFinite(d) || d < 0 || d > 100) {
        return `Item ${i + 1}: customer discount must be 0–100%`;
      }
      if (d > 0 && computeItem(i, items[i]) === null) {
        return `Item ${i + 1}: enter the final price — mandatory when a customer discount is set`;
      }
      if (d > 0) {
        const it = items[i];
        const selected = selRateIdx(i, it);
        const rates = it.rates ?? [];
        for (let k = 0; k < rates.length; k++) {
          if (k === selected || !rowShared(i, rates[k])) continue;
          if (rowFinal(i, it, k) === undefined) {
            return `Item ${i + 1}: enter a final price for alternate option ${k + 1} — mandatory when a customer discount is set`;
          }
        }
      }
    }
    return null;
  })();

  const buildItems = (finalize: boolean): EnquiryItem[] =>
    items.map((it, i) => {
      // Rate already available / not available: never touched, never finalized — open spec intimates only, rates stay actionable.
      if (it.rateAvailable || (it as any).notAvailable) return { ...it };
      const ri = selRateIdx(i, it);
      const picked = ri === undefined ? undefined : (it.rates ?? [])[ri];
      const out: EnquiryItem = { ...it, selectedVendor: picked?.vendor || undefined };
      // Persist the exact decided ROW (duplicate vendor names) + per-row
      // sales-visibility: the selected row is always shared (it IS the
      // quoted rate); other rows follow the founder's toggle, else stored.
      if (ri !== undefined) (out as any).selectedRateIdx = ri;
      else delete (out as any).selectedRateIdx;
      const c = computeItem(i, it);
      // Legacy ₹0 line: never forward ₹0. Unpriced → mark rate available for
      // Sales; a positive direct final typed now prices it directly without
      // the invalid ₹0 vendor row (founder ask 2026-12-18). A line with an
      // open not-available ask is Management's decision to approve/reject,
      // never auto-bypassed by an unrelated Save (Enquiry No 4 - 19 DEC TL).
      const hasNotAvailableAsk = openLoops(it, 'not_available').length > 0;
      if (isZeroOnlyItem(it) && !hasNotAvailableAsk) {
        if (!c || !(c.finalRate > 0)) return markRateAvailableItem(out);
        delete out.selectedVendor;
        delete (out as any).selectedRateIdx;
        out.rates = [];
      }
      out.rates = (out.rates ?? []).map((r: any, k: number) => {
        const want = k === ri || rowShared(i, r);
        const sharedFinal = want ? rowFinal(i, it, k) : undefined;
        return {
          ...r,
          sharedWithSales: want ? true : undefined,
          sharedFinalRate: sharedFinal !== undefined ? sharedFinal : undefined,
        };
      });
      // Forwardable salesNote: if founder edited it for the selected ROW,
      // persist it on that row only (procurement's note, founder-editable,
      // sales sees only the selected vendor's note with the final rate).
      // Sales-facing unit: only a Management edit travels; an untouched card
      // keeps the stored text (spread into `out` already) so a stale echo or
      // a live refresh can never wipe what sales reads.
      if (rateUnits[i] !== undefined) {
        (out as any).rateUnit = rateUnits[i].trim().slice(0, 24) || undefined;
      }
      const noteEdited = salesNotes[i] !== undefined;
      if (ri !== undefined && noteEdited) {
        out.rates = (out.rates ?? []).map((r: any, k: number) => k === ri ? { ...r, salesNote: salesNotes[i].trim() || undefined } : r);
      }
      // Management rate-request (incorrect quote / different vendor needed)
      // is sent IMMEDIATELY via sendFlagNow (not staged) — see below. Items
      // arriving here already carry the stored request, which spreads through
      // untouched (withdrawing uses withdrawFlagNow's explicit "").
      // Final customer discount % (0–100) — disclosure shown to Sales with the
      // final price only; it never discounts the vendor base or feeds markup.
      // Empty draft = explicit 0 (clear); undefined draft = keep stored.
      const discRaw = discountInputs[i];
      const discVal = discRaw !== undefined
        ? (discRaw.trim() === "" ? 0 : Number(discRaw.trim()))
        : ((it as any).finalDiscountPercent ?? undefined);
      const discNum = discVal !== undefined && discVal !== null && String(discVal).trim() !== "" ? Number(String(discVal).trim()) : undefined;
      const finalDisc = discNum !== undefined && Number.isFinite(discNum) && discNum >= 0 && discNum <= 100 && discNum !== 0 ? Math.round(discNum * 100) / 100 : undefined;
      // Explicit 0 clears (omission means "keep stored" server-side since
      // 2026-12-22 — a stale save must never wipe the discount).
      (out as any).finalDiscountPercent = finalDisc ?? 0;
      const pickedVd = Number(picked?.discountPercent);
      (out as any).finalVendorDiscountPercent = Number.isFinite(pickedVd) && pickedVd > 0 ? Math.round(pickedVd * 100) / 100 : 0;
      delete (out as any).discountReviewSkippedAt;
      if (c) {
        out.markup = c.markup;
        out.finalRate = c.finalRate;
        // A decided line is never a rate-available bypass.
        if (c.finalRate > 0 && out.rateAvailable) {
          out.rateAvailable = false;
          delete out.rateAvailableNote;
          delete out.rateAvailableAt;
        }
        if (finalize) out.finalizedAt = new Date().toISOString();
      }
      // A changed management decision is a fresh decision: stamp finalizedAt
      // so the Closed summary follows the new rate — a revise-Save completes
      // without needing a second Finalize press to look applied. Unchanged
      // saves keep the original stamp.
      if (out.finalRate !== undefined && out.finalRate !== null) {
        // Legacy rows carry vendor-only decisions (no selectedRateIdx) —
        // same vendor counts as unchanged so unrelated saves never re-stamp
        // the decision.
        const storedIdx = (it as any).selectedRateIdx;
        const idxSame = storedIdx === undefined || storedIdx === null
          ? String(out.selectedVendor ?? "") === String(it.selectedVendor ?? "")
          : String((out as any).selectedRateIdx ?? "") === String(storedIdx);
        const sameDecision =
          String(out.selectedVendor ?? "") === String(it.selectedVendor ?? "") &&
          idxSame &&
          String(out.finalRate ?? "") === String((it as any).finalRate ?? "");
        if (!sameDecision) out.finalizedAt = new Date().toISOString();
      }
      return out;
    });

  // Explicit delete: the removed quote's identity travels in `removedRates`
  // (the ONLY path that deletes a stored quote — a filtered rates array
  // alone removes nothing, so a stale snapshot can never wipe quotes).
  // Product Line import: stage a known vendor rate locally AND select it,
  // so one click both inserts and decides — Save/Finalize below commits
  // through buildItems (same gates, same stamps, trace note included).
  const stageKnownRate = (i: number, r: KnownPick) => {
    const specBits = Object.entries(r.specs ?? {}).map(([k, v]) => `${k}: ${String(v)}`.slice(0, 80));
    const metaBits = [
      r.unit ? `Unit: ${r.unit}` : "",
      r.moq ? `MOQ: ${r.moq}` : "",
      r.deliveryDays != null ? `Delivery: ${r.deliveryDays}d` : "",
    ].filter(Boolean);
    const mapped: EnquiryItemRate = {
      vendor: r.vendorName,
      rate: r.pricePerUnit,
      size: r.unit || undefined,
      discountPercent: r.discountPercent ?? undefined,
      description: [...specBits, ...metaBits].join(" · ").slice(0, 500) || undefined,
    };
    const at = (baseItems[i]?.rates?.length ?? 0) + (stagedRates[i]?.length ?? 0);
    setStagedRates((prev) => ({ ...prev, [i]: [...(prev[i] ?? []), mapped] }));
    setSel((prev) => ({ ...prev, [i]: at }));
    setShowKnown((prev) => ({ ...prev, [i]: false }));
  };

  const dropRate = (i: number, ri: number) => {
    void onSave(
      items.map((it, j) => {
        if (j !== i) return it;
        const gone: any = (it.rates ?? [])[ri];
        const key = gone ? `${String(gone.vendor ?? '')}|${Number(gone.rate)}` : null;
        return {
          ...it,
          rates: (it.rates ?? []).filter((_, k) => k !== ri),
          ...(key ? { removedRates: [...((it as any).removedRates ?? []), key] } : {}),
        };
      }),
      false,
    );
  };

  // Return a legacy internal item to procurement (exit path only — marking
  // NEW items internal is removed; everything flows through procurement).
  // Saves immediately; markup flow continues.
  const toggleInternal = (i: number, next: boolean) => {
    setSaveError(null);
    const at = new Date().toISOString();
    void (async () => {
      try {
        await onSave(
          items.map((it, j) => (j === i ? { ...it, internalRates: next, internalRatesAt: next ? at : undefined } : it)),
          false,
        );
      } catch (e: any) {
        setSaveError(e?.message || "Save failed — please retry.");
      }
    })();
  };

  // Ask procurement for rates IMMEDIATELY (no separate Save needed): the
  // loop record opens straight away so it can never be lost by closing the
  // panel. The ask is a pure signal: existing quotes and decisions stay
  // intact, and the handoff reopens server-side.
  const sendFlagNow = (i: number) => {
    const note = reqNote.trim() || "requested";
    setSaveError(null);
    setFlagBusy(true);
    void (async () => {
      try {
        await onSave(
          items.map((it, j) => (j === i ? { ...it, loopOpen: { kind: "rates" as const, text: note } } : it)),
          false,
        );
        setReqOpen(null);
        setReqNote("");
      } catch (e: any) {
        setSaveError(e?.message || "Flag failed — please retry.");
      } finally {
        setFlagBusy(false);
      }
    })();
  };

  // Loop verbs (immediate, same pattern): answer / forward / withdraw /
  // reject sales queries; reject not-available asks. Answers carry the
  // reply sales sees; forwards route the query to procurement.
  const loopAnswerNow = (i: number, id: string, text: string, media?: EnquiryItem["media"]) => {
    setSaveError(null);
    setFlagBusy(true);
    void (async () => {
      try {
        await onSave(
          items.map((it, j) => (j === i ? { ...it, loopAnswer: { id, text, media } } : it)),
          false,
        );
      } catch (e: any) {
        setSaveError(e?.message || "Answer failed — please retry.");
      } finally {
        setFlagBusy(false);
      }
    })();
  };
  const loopForwardNow = (i: number, id: string, to: "management" | "procurement" | "sales", text?: string, media?: EnquiryMedia[]) => {
    setSaveError(null);
    setFlagBusy(true);
    void (async () => {
      try {
        await onSave(
          items.map((it, j) => (j === i
            ? { ...it, loopForward: { id, to, ...(text !== undefined ? { text } : {}), ...(media !== undefined ? { media } : {}) } }
            : it)),
          false,
        );
      } catch (e: any) {
        setSaveError(e?.message || "Forward failed — please retry.");
      } finally {
        setFlagBusy(false);
      }
    })();
  };
  const loopWithdrawNow = (i: number, id: string) => {
    setSaveError(null);
    setFlagBusy(true);
    void (async () => {
      try {
        await onSave(
          items.map((it, j) => (j === i ? { ...it, loopWithdraw: { id } } : it)),
          false,
        );
      } catch (e: any) {
        setSaveError(e?.message || "Withdraw failed — please retry.");
      } finally {
        setFlagBusy(false);
      }
    })();
  };
  const loopRejectNow = (i: number, id: string) => {
    setSaveError(null);
    setFlagBusy(true);
    void (async () => {
      try {
        await onSave(
          items.map((it, j) => (j === i ? { ...it, loopReject: { id } } : it)),
          false,
        );
      } catch (e: any) {
        setSaveError(e?.message || "Reject failed — please retry.");
      } finally {
        setFlagBusy(false);
      }
    })();
  };

  // Withdraw an unanswered rate ask (explicit loop verb).
  const withdrawFlagNow = (i: number) => {
    const rec = openLoops(items[i], 'rates')[0];
    if (!rec) return;
    loopWithdrawNow(i, rec.id);
  };

  const handleNotAvailable = (i: number) => {
    const reason = notAvailableReason.trim();
    setSaveError(null);
    setFlagBusy(true);
    void (async () => {
      try {
        await onSave(
          items.map((it, j) => (j === i ? { ...(it as any), notAvailable: true, notAvailableReason: reason || undefined, notAvailableAt: new Date().toISOString() } as any : it)),
          false,
        );
        setNotAvailableOpen(null);
        setNotAvailableReason("");
      } catch (e: any) {
        setSaveError(e?.message || "Mark failed — please retry.");
      } finally {
        setFlagBusy(false);
      }
    })();
  };

  const handleClearNotAvailable = (i: number) => {
    setSaveError(null);
    setFlagBusy(true);
    void (async () => {
      try {
        await onSave(
          items.map((it, j) => (j === i ? { ...(it as any), notAvailable: undefined, notAvailableReason: undefined, notAvailableAt: undefined } as any : it)),
          false,
        );
      } catch (e: any) {
        setSaveError(e?.message || "Clear failed — please retry.");
      } finally {
        setFlagBusy(false);
      }
    })();
  };

  const handleRejectNotAvailable = (i: number) => {
    const rec = openLoops(items[i], 'not_available')[0];
    if (!rec) return;
    loopRejectNow(i, rec.id);
  };

  // Fire-and-forget item save for LoopCards verbs (same surfacing as the
  // other immediate actions: errors land in the panel banner).
  const saveLoopItems = (i: number, fn: (it: any) => any) => {
    setSaveError(null);
    const p = onSave(items.map((it, j) => (j === i ? fn(it) : it)), false) as unknown as Promise<void> | void;
    if (p && typeof (p as any).catch === "function") {
      void (p as Promise<void>).catch((e: any) => setSaveError(e?.message || "Save failed — please retry."));
    }
  };

  const doSave = async (finalize: boolean) => {
    if (discountValidationError) {
      setSaveError(discountValidationError);
      setSavedTick(false);
      return;
    }
    setBusy(true);
    setSaveError(null);
    setSavedTick(false);
    try {
      const built = buildItems(finalize);
      await onSave(built, finalize, withSeedDecision(baseItems, seedRef.current));
      seedRef.current = decisionSeed(built);
      // Success: drop the just-saved drafts so the panel shows stored truth.
      // Direct finals (blank vendor, no rates) reopen in Final ₹ mode —
      // otherwise the cleared mode would read them as undecided.
      const m: Record<number, MarkupMode> = {};
      built.forEach((b, i) => {
        if (b.finalRate !== undefined && b.finalRate !== null
          && ((!b.selectedVendor && ((b.rates ?? []).length === 0)) || Number((b as any).finalDiscountPercent) > 0)) m[i] = "final";
      });
      setPctInputs({});
      setFinalInputs({});
      setDiscountInputs({});
      setSalesNotes({});
      setSharedInputs(sharedDraftsFromItems(built));
      setModes(m);
      setReqOpen(null);
      setRevise({});
      setSavedTick(true);
    } catch (e: any) {
      if (e instanceof SaveConflict) setReseed(e.lineIds);
      setSaveError(e?.message || "Save failed — please retry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mobile-readable rounded-2xl border border-amber-500/20 bg-[var(--bg-card)] p-3 space-y-3 md:p-4 md:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">💼 Rate Review — {enquiry.estNumber || "—"}</h3>
        <span className={`px-2 py-0.5 text-[10px] rounded-full font-extrabold uppercase tracking-wide border ${
          finalized
            ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/30"
            : "text-amber-400 bg-amber-500/10 border-amber-500/30"
        }`}>
          {RATE_STATUS_LABEL[enquiry.rateStatus ?? ""] ?? "Rate Pending"}
        </span>
      </div>

      {(() => {
        const decided = items
          .map((it, i) => ({ it, i }))
          .filter(({ it }) => it.finalRate !== undefined && it.finalRate !== null);
        if (decided.length === 0 || !closedSummary) return null;
        return (
          <div className="rounded-xl border border-[var(--border-card)] overflow-hidden">
            <button type="button" onClick={() => setShowClosed((v) => !v)}
              aria-expanded={showClosed}
              className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-[var(--surface-sunken)] px-3 py-2.5 text-left">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                  Closed — decision made
                </span>
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">{decided.length}</span>
              </span>
              <span className="text-[11px] font-bold text-[var(--text-tertiary)]">{showClosed ? "Hide ▴" : "Show ▾"}</span>
            </button>
            {showClosed && (
              <ul className="border-t border-[var(--border-card)] divide-y divide-[var(--border-card)]">
                {decided.map(({ it, i }) => {
                  const rates = it.rates ?? [];
                  const selectedIdx = typeof (it as any).selectedRateIdx === "number"
                    ? Number((it as any).selectedRateIdx)
                    : rates.findIndex((r) => r.vendor === (it.selectedVendor ?? ""));
                  const selQuote: any = selectedIdx >= 0 ? rates[selectedIdx] : undefined;
                  const vRate = selQuote?.rate;
                  const vDisc = vendorDiscountOf(it);
                  const cDisc = Number((it as any).finalDiscountPercent) || 0;
                  const vBase = vRate !== undefined && vDisc > 0
                    ? round2(Number(vRate) * (1 - vDisc / 100))
                    : null;
                  const selectedVendor = it.selectedVendor || selQuote?.vendor || "";
                  return (
                    <li key={i} className="space-y-1.5 px-3 py-2.5 text-[11px]">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-extrabold text-[var(--text-primary)]">
                          Item {i + 1}{it.name ? ` — ${it.name}` : ""}
                        </span>
                        {it.qty && <span className="text-[var(--text-tertiary)] font-semibold">× {it.qty}</span>}
                        <span className="ml-auto font-mono text-[var(--text-secondary)]">
                          {selectedVendor ? `${selectedVendor} · ` : ""}{(selQuote as any)?.size ? `${String((selQuote as any).size).slice(0, 40)} · ` : ""}{vRate !== undefined ? `₹${Number(vRate).toLocaleString("en-IN")} → ` : ""}
                          <span className="font-extrabold text-emerald-400">₹{Number(it.finalRate).toLocaleString("en-IN")}</span>
                        </span>
                        {it.finalizedAt && (
                          <span className="text-[var(--text-tertiary)]">{historyDateChip(it.finalizedAt)}</span>
                        )}
                      </div>
                      {(vDisc > 0 || cDisc > 0) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-semibold text-emerald-600 dark:text-emerald-400">
                          {vDisc > 0 && (
                            <span>
                              Vendor discount received: {vDisc}% off{vBase !== null ? ` · base ₹${vBase.toLocaleString("en-IN")}` : ""}
                            </span>
                          )}
                          {cDisc > 0 && (
                            <span>
                              Customer discount quoted: {cDisc}% off · final ₹{Number(it.finalRate).toLocaleString("en-IN")} (list ₹{listRateFromNet(Number(it.finalRate), cDisc).toLocaleString("en-IN")})
                            </span>
                          )}
                        </div>
                      )}
                      <details className="group rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)]/20">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-2 font-bold text-[var(--text-secondary)]">
                          <span>Item {i + 1} — vendor rates &amp; details ({rates.length})</span>
                          <span className="text-[var(--text-tertiary)] group-open:hidden">Show ▾</span>
                          <span className="hidden text-[var(--text-tertiary)] group-open:inline">Hide ▴</span>
                        </summary>
                        <div className="space-y-2 border-t border-[var(--border-card)] p-2.5">
                          {it.spec && <SpecPara spec={it.spec} raw={(it as any).aiPending === true} leadNo={captureLeadNo} className="text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed" />}
                          <ItemMediaStrip media={it.media} onOpen={openLightbox} />
                          {rates.length === 0 ? (
                            <p className="text-[var(--text-tertiary)] italic">Direct final price — no vendor quote.</p>
                          ) : (
                            <div className="space-y-1">
                              {rates.map((r, rj) => {
                                const picked = rj === selectedIdx;
                                const refs: any[] = r.references ?? [];
                                return (
                                  <label key={rj}
                                    className={`flex items-start gap-2 rounded-lg border p-2 ${
                                      picked ? "border-indigo-500/40 bg-indigo-500/5" : "border-transparent"
                                    }`}>
                                    <input
                                      type="radio"
                                      checked={picked}
                                      disabled
                                      readOnly
                                      className="accent-indigo-500 mt-0.5 disabled:opacity-60"
                                    />
                                    <span className="min-w-0 flex-1 space-y-1">
                                      <span className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-[var(--text-primary)]">
                                          {r.vendor}{(r as any)?.size ? <span className="font-semibold text-[var(--text-secondary)]"> · {String((r as any).size).slice(0, 60)}</span> : null}
                                        </span>
                                        {r.specSame === false && (
                                          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                                            Spec differs
                                          </span>
                                        )}
                                        <span className="font-mono text-[var(--text-secondary)]">₹{Number(r.rate).toLocaleString("en-IN")}</span>
                                        {(r as any).discountPercent !== undefined && (r as any).discountPercent !== null && (
                                          <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                                            {String((r as any).discountPercent)}% vendor off
                                          </span>
                                        )}
                                        {picked && (
                                          <span className="rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">
                                            Quoted ✓
                                          </span>
                                        )}
                                      </span>
                                      {r.description && (
                                        <span className="block whitespace-pre-wrap leading-relaxed text-[var(--text-tertiary)]">{r.description}</span>
                                      )}
                                      {(r as any).salesNote && (
                                        <span className="block whitespace-pre-wrap border-l-2 border-emerald-500/30 pl-2 leading-relaxed text-emerald-600 dark:text-emerald-400">
                                          <span className="font-bold">For sales: </span>{String((r as any).salesNote)}
                                        </span>
                                      )}
                                      {r.specSame === false && r.specDiff && (
                                        <span className="block whitespace-pre-wrap leading-relaxed text-amber-600 dark:text-amber-400">
                                          <span className="font-bold">Their spec: </span>{r.specDiff}
                                        </span>
                                      )}
                                      {refs.length > 0 && (
                                        <span className="flex flex-wrap gap-1.5 pt-0.5">
                                          {refs.map((m, mi) => {
                                            const list = refs.filter((x: any) => x.type !== "video" && x.type !== "pdf").map((x: any) => x.url);
                                            return m.type === "video" ? (
                                              <video key={mi} src={m.url} controls preload="metadata" className="h-12 w-20 rounded-lg border border-[var(--border-card)] bg-black object-cover" />
                                            ) : m.type === "pdf" ? (
                                              <a key={mi} href={m.url} download={m.name || `vendor-ref-${mi + 1}.pdf`} onClick={(e) => e.stopPropagation()}
                                                className="max-w-[8rem] truncate rounded-lg border border-[var(--border-card)] bg-red-500/10 px-2 py-1.5 text-[10px] font-bold text-[var(--text-primary)]">
                                                {m.name || "PDF"}
                                              </a>
                                            ) : (
                                              // eslint-disable-next-line @next/next/no-img-element
                                              <img key={mi} src={m.url} alt={`Vendor reference ${mi + 1}`} className="h-12 w-12 cursor-zoom-in rounded-lg border border-[var(--border-card)] object-cover" onClick={() => openLightbox(m.url, list, Math.max(0, list.indexOf(m.url)))} loading="lazy" decoding="async" />
                                            );
                                          })}
                                        </span>
                                      )}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })()}

      {items.length === 0 ? (
        <p className="text-xs text-[var(--text-tertiary)] italic">No items on this enquiry yet.</p>
      ) : (
        <div className="space-y-3">
          {(items.some((it) => isSpecDraftPendingManagement(it)) || items.some((it) => isSpecForwardedToSales(it))) && (
            <p className="text-[11px] font-semibold text-amber-400/90">
              {items.filter((it) => isSpecDraftPendingManagement(it)).length > 0 && (
                <>{items.filter((it) => isSpecDraftPendingManagement(it)).length} fix-spec draft{items.filter((it) => isSpecDraftPendingManagement(it)).length === 1 ? "" : "s"} from Procurement — confirm before Sales sees them. </>
              )}
              {items.filter((it) => isSpecForwardedToSales(it)).length > 0 && (
                <>{items.filter((it) => isSpecForwardedToSales(it)).length} spec request{items.filter((it) => isSpecForwardedToSales(it)).length === 1 ? "" : "s"} sent to Sales. </>
              )}
              Vendor rates remain actionable below.
            </p>
          )}
          {items.map((it, i) => {
            if (itemFilter && !itemFilter(i)) return null; // optional item split filter
            // Quote Stage: decided lines live inside the Closed section above
            // (summary + vendor rates). Lead Stage keeps every item visible in
            // its desk buckets as before.
            if (quoteStage && closedSummary && it.finalRate !== undefined && it.finalRate !== null
              && !it.rateAvailable && !(it as any).notAvailable && !revise[i]) return null;
            // Rate available = decided automatically (founder ask 2026-12-17):
            // the item stays VISIBLE as a read-only decided card instead of a
            // "skipped" line, so management sees every line of the enquiry.
            if (it.rateAvailable && !(Number(it.finalRate) > 0)) {
              return (
                <div key={i} className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs font-extrabold text-[var(--text-primary)]">Item {i + 1}{it.name ? ` — ${it.name}` : ""}</span>
                    {it.qty && <span className="text-[11px] text-[var(--text-secondary)] font-semibold">Qty: {it.qty}</span>}
                    <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border whitespace-nowrap bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 sm:ml-auto">
                      Decided · rate available
                    </span>
                  </div>
                  {it.rateAvailableNote && (
                    <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {String(it.rateAvailableNote)}
                    </p>
                  )}
                  {it.spec && (
                    <SpecPara spec={it.spec} raw={(it as any).aiPending === true} leadNo={captureLeadNo} className="text-xs text-[var(--text-secondary)] font-medium whitespace-pre-wrap leading-relaxed" />
                  )}
                  <ItemMediaStrip media={it.media} onOpen={openLightbox} />
                  <ItemQueries itemIndex={i} itemName={it.name} part="open" context={<ItemPriceFacts it={it} />} />
                </div>
              );
            }
            if ((it as any).notAvailable) {
              return (
                <div key={i} className="rounded-xl border border-[var(--border-card)] bg-[var(--surface-sunken)] p-3 space-y-2">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs font-extrabold text-[var(--text-primary)]">
                      Item {i + 1}{it.name ? ` — ${it.name}` : ""}
                    </span>
                    {it.qty && (
                      <span className="text-[11px] text-[var(--text-secondary)] font-semibold">Qty: {it.qty}</span>
                    )}
                    <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border whitespace-nowrap bg-[var(--bg-input)] text-[var(--text-secondary)] border-[var(--border-card)] sm:ml-auto">
                      Not available
                    </span>
                  </div>
                  {it.spec && (
                    <SpecPara spec={it.spec} raw={(it as any).aiPending === true} leadNo={captureLeadNo} className="text-xs text-[var(--text-secondary)] font-medium whitespace-pre-wrap leading-relaxed" />
                  )}
                  <ItemMediaStrip media={it.media} onOpen={openLightbox} />
                  <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)]/40 p-2.5 text-[11px] leading-relaxed">
                    <p className="font-extrabold text-[var(--text-secondary)] uppercase tracking-wide text-[10px]">Marked as not available — visible to sales</p>
                    {(it as any).notAvailableReason && (
                      <p className="mt-0.5 text-[var(--text-secondary)] whitespace-pre-wrap">{String((it as any).notAvailableReason)}</p>
                    )}
                    <p className="mt-1 text-[var(--text-tertiary)]">
                      Marked {historyDateChip((it as any).notAvailableAt) || "recently"} · Sales sees this as not available.
                    </p>
                  </div>
                  <LoopCards
                    item={it}
                    mode="management"
                    onOpen={(kind, text, media) => saveLoopItems(i, (x: any) => ({ ...x, loopOpen: { kind, text, media } }))}
                    onAnswer={(id, text, media) => loopAnswerNow(i, id, text, media)}
                    onForward={(id, to) => loopForwardNow(i, id, to)}
                    onWithdraw={(id) => loopWithdrawNow(i, id)}
                    onReject={(id) => loopRejectNow(i, id)}
                    onOpenLightbox={openLightbox}
                  />
                  <ItemQueries itemIndex={i} itemName={it.name} part="open" context={<ItemPriceFacts it={it} />} />
                  <button type="button" onClick={() => handleClearNotAvailable(i)} disabled={flagBusy}
                    className="px-2.5 py-1.5 bg-transparent border border-[var(--border-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)] font-bold text-[11px] rounded-lg cursor-pointer disabled:opacity-50">
                    ↩ Clear — available again
                  </button>
                </div>
              );
            }
            if (openLoops(it, 'not_available').length > 0) {
              return (
                <div key={i} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs font-extrabold text-[var(--text-primary)]">
                      Item {i + 1}{it.name ? ` — ${it.name}` : ""}
                    </span>
                    {it.qty && (
                      <span className="text-[11px] text-[var(--text-secondary)] font-semibold">Qty: {it.qty}</span>
                    )}
                    <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border whitespace-nowrap bg-amber-500/10 text-amber-400 border-amber-500/30 sm:ml-auto">
                      Not available requested
                    </span>
                  </div>
                  {it.spec && (
                    <SpecPara spec={it.spec} raw={(it as any).aiPending === true} leadNo={captureLeadNo} className="text-xs text-[var(--text-secondary)] font-medium whitespace-pre-wrap leading-relaxed" />
                  )}
                  <ItemMediaStrip media={it.media} onOpen={openLightbox} />
                  <LoopCards
                    item={it}
                    mode="management"
                    onOpen={(kind, text, media) => saveLoopItems(i, (x: any) => ({ ...x, loopOpen: { kind, text, media } }))}
                    onAnswer={(id, text, media) => loopAnswerNow(i, id, text, media)}
                    onForward={(id, to) => loopForwardNow(i, id, to)}
                    onWithdraw={(id) => loopWithdrawNow(i, id)}
                    onReject={(id) => loopRejectNow(i, id)}
                    onOpenLightbox={openLightbox}
                  />
                  <ItemQueries itemIndex={i} itemName={it.name} part="open" context={<ItemPriceFacts it={it} />} />
                  {notAvailableOpen === i ? (
                    <div className="space-y-1.5 rounded-lg border border-dashed border-[var(--border-card)] p-2">
                      <input
                        value={notAvailableReason}
                        onChange={(e) => setNotAvailableReason(e.target.value)}
                        placeholder="Shared text for sales (e.g. Material not available — alternative suggested…)"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                      />
                      <div className="flex gap-2">
                        <button type="button" onClick={() => handleNotAvailable(i)} disabled={flagBusy}
                          className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] rounded-lg cursor-pointer border-0 disabled:opacity-50">
                          {flagBusy ? "Approving…" : "Approve — share with sales"}
                        </button>
                        <button type="button" onClick={() => { setNotAvailableOpen(null); setNotAvailableReason(""); }}
                          className="px-3 py-1.5 font-bold text-[11px] rounded-lg cursor-pointer border-0 bg-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => { setNotAvailableOpen(i); setNotAvailableReason(String(openLoops(it, 'not_available')[0]?.text ?? "")); }}
                        className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] rounded-lg cursor-pointer border-0">
                        Approve — share with sales
                      </button>
                      <button type="button" onClick={() => handleRejectNotAvailable(i)} disabled={flagBusy}
                        className="px-2.5 py-1.5 bg-transparent border border-[var(--border-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-input)] hover:text-[var(--text-primary)] font-bold text-[11px] rounded-lg cursor-pointer disabled:opacity-50">
                        Reject — keep in procurement
                      </button>
                    </div>
                  )}
                </div>
              );
            }
            // Flagged intimates only — vendor rates stay visible and actionable (per founder: open spec with rates shows in Management).
            // Answered asks show no banner (audit trail lives in the loop cards below).
            // Procurement's fix-spec request stays a draft until Management confirms
            // or edits it; only then does it become a Sales-facing hold.
            const specDraft = openLoops(it, 'spec', 'management').find((l) => l.openedBy === 'procurement');
            const forwardedSpec = !isSpecDraftPendingManagement(it) ? openLoops(it, 'spec', 'sales')[0] : undefined;
            const flaggedBanner = sent ? null : specDraft ? (
              <FixSpecDraft key={specDraft.id} draft={specDraft} busy={flagBusy}
                onForward={(id, text, media) => loopForwardNow(i, id, 'sales', text, media)}
                onReject={(id) => loopRejectNow(i, id)}
                onOpenLightbox={openLightbox} />
            ) : forwardedSpec ? (
              <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-2.5 text-[11px] leading-relaxed">
                <p className="font-extrabold text-red-400 uppercase tracking-wide text-[10px]">Spec flagged — sent to Sales</p>
                <p className="mt-0.5 text-[var(--text-secondary)] whitespace-pre-wrap">{forwardedSpec.text}</p>
                <p className="mt-1 text-[var(--text-tertiary)]">Sent {historyDateChip(forwardedSpec.forwarded?.at ?? forwardedSpec.openedAt) || "recently"} · Sales is fixing the spec; rates remain actionable.</p>
              </div>
            ) : null;
            // Procurement escalated this unquoted item to Management: the
            // only input Management owes is the final price Sales will see.
            if (it.internalRates && (it.rates ?? []).length === 0 && (it.finalRate === undefined || it.finalRate === null)) {
              const previewFinal = computeItem(i, it);
              return (
                <div key={i} className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3 space-y-2">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-xs font-extrabold text-[var(--text-primary)]">
                      Item {i + 1}{it.name ? ` — ${it.name}` : ""}
                    </span>
                    {it.qty && (
                      <span className="text-[11px] text-[var(--text-secondary)] font-semibold">Qty: {it.qty}</span>
                    )}
                    <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border whitespace-nowrap bg-violet-500/10 text-violet-400 border-violet-500/30 sm:ml-auto">
                      Management rate
                    </span>
                  </div>
                  {it.spec && (
                    <SpecPara spec={it.spec} raw={(it as any).aiPending === true} leadNo={captureLeadNo} className="text-xs text-[var(--text-secondary)] font-medium whitespace-pre-wrap leading-relaxed" />
                  )}
                  <ItemMediaStrip media={it.media} onOpen={openLightbox} />
                  <div className="rounded-lg border border-violet-500/25 bg-violet-500/5 p-2.5 text-[11px] leading-relaxed">
                    <p className="font-extrabold text-violet-500 uppercase tracking-wide text-[10px]">Escalated by Procurement — final price only</p>
                    <p className="mt-0.5 text-[var(--text-secondary)]">Procurement completed its part. Enter the final price Sales should see; no vendor quote or markup is needed.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={finalInputs[i] ?? ""}
                      onChange={(e) => {
                        setFinalInputs((prev) => ({ ...prev, [i]: e.target.value }));
                        setModes((prev) => ({ ...prev, [i]: "final" }));
                      }}
                      placeholder="Final price ₹"
                      inputMode="decimal"
                      className="w-36 px-2.5 py-1.5 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-violet-500/40"
                    />
                    {previewFinal && (
                      <span className="text-[11px] font-extrabold text-emerald-400">
                        Final: {fmtINR(previewFinal.finalRate)}{previewFinal.unrounded !== previewFinal.finalRate ? " (rounded ↑)" : ""}
                      </span>
                    )}
                  </div>
                  <ItemQueries itemIndex={i} itemName={it.name} part="open" context={<ItemPriceFacts it={it} />} />
                  <button type="button" onClick={() => toggleInternal(i, false)}
                    className="px-2 py-1 bg-transparent border-0 text-[11px] font-bold text-violet-400 hover:text-violet-300 cursor-pointer">
                    ← Return to procurement
                  </button>
                </div>
              );
            }
            const rates = it.rates ?? [];
            // "No vendor rate" means no POSITIVE rate: a ₹0 price-list row
            // still has nothing to mark up, so it must take the direct
            // final-price path (a % markup over ₹0 is meaningless).
            const vendorRates = rates.filter((r: any) => Number(r?.rate) > 0);
            const hasVendorRate = vendorRates.length > 0;
            const ri = selRateIdx(i, it);
            const rate = ri === undefined ? undefined : rates[ri]?.rate;
            const customerDiscount = discountFor(i, it);
            const mode: MarkupMode = customerDiscount > 0 ? "final" : (modes[i] ?? "percent");
            const computed = computeItem(i, it);
            const preview = computed ? computed.finalRate : null;
            const wasRounded = !!computed && computed.unrounded !== computed.finalRate;
            const isItemLocked = it.finalRate !== undefined && it.finalRate !== null && Number(it.finalRate) > 0 && !revise[i];
            return (
              <div key={i} className="rounded-xl border border-[var(--border-card)] p-3 space-y-2">
                {/* Open queries first — above the item and its rate (founder ask 2026-12-17). */}
                <ItemQueries itemIndex={i} itemName={it.name} part="open" context={<ItemPriceFacts it={it} />} />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 break-words text-xs font-extrabold text-[var(--text-primary)]">Item {i + 1}{it.name ? ` — ${it.name}` : ""}</span>
                  {it.internalRates && (
                    <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border whitespace-nowrap bg-violet-500/10 text-violet-400 border-violet-500/30 flex-shrink-0">
                      Internal
                    </span>
                  )}
                  </label>
                  {it.qty && <span className="text-[11px] text-[var(--text-secondary)] font-semibold flex-shrink-0">Qty: {it.qty}</span>}
                </div>
                {it.spec && (
                  <SpecPara spec={it.spec} raw={(it as any).aiPending === true} leadNo={captureLeadNo} className="text-xs text-[var(--text-secondary)] font-medium whitespace-pre-wrap leading-relaxed" />
                )}
                <ItemMediaStrip media={it.media} onOpen={openLightbox} />
                {flaggedBanner}
                <SalesClarification item={it} />
                <LoopCards
                  item={it}
                  mode="management"
                  onOpen={(kind, text, media) => saveLoopItems(i, (x: any) => ({ ...x, loopOpen: { kind, text, media } }))}
                  onAnswer={(id, text, media) => loopAnswerNow(i, id, text, media)}
                  onForward={(id, to) => loopForwardNow(i, id, to)}
                  onWithdraw={(id) => loopWithdrawNow(i, id)}
                  onReject={(id) => loopRejectNow(i, id)}
                  onOpenLightbox={openLightbox}
                  collapseClosed
                />
                {(it as any).expectedRate !== undefined && (it as any).expectedRate !== null && (
                  <p className="text-[11px] font-extrabold text-sky-400">
                    🎯 Client expects ₹{Number((it as any).expectedRate).toLocaleString("en-IN")}
                    {(it as any).expectedNote ? ` — ${String((it as any).expectedNote)}` : ""}
                  </p>
                )}
                {!isItemLocked && showKnown[i] && (
                  <div>
                    <KnownRatesPicker
                      itemName={it.name ?? ""}
                      itemSpec={it.spec}
                      itemQty={it.qty}
                      selectLabel="Use this rate"
                      onSelect={(r) => stageKnownRate(i, r)}
                    />
                    <button type="button" onClick={() => setShowKnown((prev) => ({ ...prev, [i]: false }))}
                      className="mt-1 px-2 py-1 font-bold text-[11px] rounded-lg cursor-pointer border-0 bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                      Close known rates
                    </button>
                  </div>
                )}
                {!isItemLocked && hasVendorRate && (
                  <StepLabel n={1} text={vendorRates.length === 1 ? "Vendor quote" : `Pick the vendor quote (${vendorRates.length})`} />
                )}
                {!hasVendorRate ? (
                  <div className="space-y-2">
                    {isItemLocked ? null : (
                      <>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          No vendor rates yet — set the final price directly below (no vendor quote needed)
                          {isOpenSpecFlag(it) ? " — this overrides the spec hold, flagged for the record" : ""}.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            value={finalInputs[i] ?? ""}
                            onChange={(e) => {
                              setFinalInputs((prev) => ({ ...prev, [i]: e.target.value }));
                              setModes((prev) => ({ ...prev, [i]: "final" }));
                            }}
                            placeholder="Final price ₹"
                            inputMode="decimal"
                            className="w-full px-2 py-2 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40 sm:w-32 sm:py-1"
                          />
                          {(() => {
                            const dc = computeItem(i, it);
                            return dc ? (
                              <span className="text-[11px] font-extrabold text-emerald-400">
                                Final: {fmtINR(dc.finalRate)}{dc.unrounded !== dc.finalRate ? " (rounded ↑)" : ""}
                              </span>
                            ) : null;
                          })()}
                        </div>
                      </>
                    )}
                    {/* No procurement rates: management prices the line
                        directly with the final-price input above. The old
                        "add a vendor rate & finalize" form is gone (2026-12-18)
                        — management no longer has to source a vendor rate. */}
                  </div>
                ) : (
                  <div className="space-y-1">
                    {rates.map((r, rj) => (
                      <label key={rj} className={`flex items-start gap-2 text-[11px] rounded-lg border border-transparent p-1.5 ${isItemLocked ? "opacity-60" : "cursor-pointer has-checked:border-indigo-500/40 has-checked:bg-indigo-500/5"}`}>
                        <input
                          type="radio"
                          name={`vendor-${enquiry.id}-${i}`}
                          checked={ri === rj}
                          disabled={isItemLocked || !(Number(r.rate) > 0)}
                          title={!(Number(r.rate) > 0) ? "₹0 vendor rates are not valid prices" : undefined}
                          onChange={() => {
                            setSel((prev) => ({ ...prev, [i]: rj }));
                            // Vendor discount stays internal; the customer
                            // discount is Management's own disclosure input.
                            // Switching rows drops the other row's note draft —
                            // otherwise it would stamp onto this row at save.
                            setSalesNotes((prev) => {
                              if (prev[i] === undefined) return prev;
                              const n = { ...prev };
                              delete n[i];
                              return n;
                            });
                          }}
                          className="accent-indigo-500 mt-0.5 disabled:opacity-50"
                        />
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2 flex-wrap">
                            <span className="text-[var(--text-primary)] font-semibold">{r.vendor}{(r as any)?.size ? <span className="font-semibold text-[var(--text-secondary)]"> · {String((r as any).size).slice(0, 60)}</span> : ""}</span>
                            {r.specSame === false && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide bg-amber-500/10 text-amber-400 border border-amber-500/30">Spec differs</span>
                            )}
                            <span className="font-mono text-[var(--text-secondary)]">₹{Number(r.rate).toLocaleString("en-IN")}</span>
                            {(it as any).expectedRate !== undefined && (it as any).expectedRate !== null && Number(r.rate) <= Number((it as any).expectedRate) && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">✓ within target</span>
                            )}
                            {(r as any).discountPercent !== undefined && (r as any).discountPercent !== null && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">{String((r as any).discountPercent)}% vendor off</span>
                            )}
                            {ri === rj ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide bg-indigo-500/10 text-indigo-300 border border-indigo-500/30" title="The quoted rate — always shown to sales">Quoted ✓</span>
                            ) : !isItemLocked && (
                              <button type="button"
                                onClick={() => {
                                  const k = shareKey(i, r);
                                  setShareToggled((prev) => ({ ...prev, [k]: !(prev[k] ?? (r as any)?.sharedWithSales === true) }));
                                }}
                                title="Show this quote to sales as an alternate option beside the quoted rate"
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide border cursor-pointer ${(shareToggled[shareKey(i, r)] ?? (r as any)?.sharedWithSales === true) ? "bg-sky-500/10 text-sky-300 border-sky-500/30" : "bg-transparent text-[var(--text-tertiary)] border-[var(--border-card)] hover:text-[var(--text-secondary)]"}`}>
                                {(shareToggled[shareKey(i, r)] ?? (r as any)?.sharedWithSales === true) ? "Shared ✓" : "Share with sales"}
                              </button>
                            )}
                            {(!locked || revise[i] || it.finalRate === undefined || it.finalRate === null) && (
                               <button type="button" onClick={() => dropRate(i, rj)} title="Remove incorrect rate"
                                className="text-[var(--text-tertiary)] hover:text-red-400 font-bold cursor-pointer bg-transparent border-0 flex-shrink-0 px-0.5">×</button>
                            )}
                          </span>
                          {!isItemLocked && ri !== rj && rowShared(i, r) && (
                            <span className="block">
                              <SharedRatePrice rate={r} discount={discountFor(i, it)}
                                fallbackPct={resolvePct(i, it)} draft={rowDraft(i, r)}
                                onChange={(next) => setRowDraft(i, r, next)} />
                            </span>
                          )}
                          {r.description && (
                            <span className="block text-[var(--text-tertiary)] whitespace-pre-wrap leading-relaxed mt-0.5">{r.description}</span>
                          )}
                          {(r as any)?.salesNote && (
                            <span className="block text-[11px] text-emerald-600 dark:text-emerald-400 whitespace-pre-wrap leading-relaxed mt-0.5 border-l-2 border-emerald-500/30 pl-2" title="Procurement's note for sales">
                              <span className="font-bold">For sales: </span>{String((r as any).salesNote)}
                            </span>
                          )}
                          {r.specSame === false && r.specDiff && (
                            <span className="block text-amber-400/90 whitespace-pre-wrap leading-relaxed mt-0.5">
                              <span className="font-bold">Their spec: </span>{r.specDiff}
                            </span>
                          )}
                          {(r.references ?? []).length > 0 && (
                            <span className="flex flex-wrap gap-1.5 mt-1">
                              {(r.references ?? []).map((m, mi) => {
                                const list = (r.references ?? []).filter((x: any) => x.type !== "video" && x.type !== "pdf").map((x: any) => x.url);
                                return m.type === "video" ? (
                                  <video key={mi} src={m.url} controls preload="metadata" className="w-20 h-12 rounded-lg object-cover border border-[var(--border-card)] bg-black" />
                                ) : m.type === "pdf" ? (
                                  <a key={mi} href={m.url} download={m.name || `vendor-ref-${mi + 1}.pdf`} onClick={(e) => e.stopPropagation()}
                                    className="px-2 py-1.5 rounded-lg border border-[var(--border-card)] bg-red-500/10 hover:bg-red-500/20 transition-colors text-[10px] font-bold text-[var(--text-primary)] truncate max-w-[8rem]">
                                    {m.name || "PDF"}
                                  </a>
                                ) : (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img key={mi} src={m.url} alt={`Vendor reference ${mi + 1}`} className="w-12 h-12 rounded-lg object-cover border border-[var(--border-card)] cursor-zoom-in" onClick={() => openLightbox(m.url, list, Math.max(0, list.indexOf(m.url)))} loading="lazy" decoding="async" />
                                );
                              })}
                            </span>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {(hasVendorRate || isItemLocked) && (
                <div className={isItemLocked || !hasVendorRate ? "space-y-1.5" : "space-y-2 rounded-xl border border-indigo-500/25 bg-indigo-500/[0.04] p-3"}>
                  {!isItemLocked && hasVendorRate && <StepLabel n={2} text="Set the price for sales" />}
                  {isItemLocked ? (
                    <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-2.5 space-y-1.5">
                      <p className="text-[11px] font-extrabold text-emerald-400">
                        {it.internalRates ? "Management final price" : !it.selectedVendor && (it.rates ?? []).length === 0 ? "Direct final (no vendor quote)" : "Rate Received"}: ₹{Number(it.finalRate).toLocaleString("en-IN")}
                        {(it as any).finalDiscountPercent ? ` · ${(it as any).finalDiscountPercent}% customer off (list ₹${listRateFromNet(Number(it.finalRate), Number((it as any).finalDiscountPercent)).toLocaleString("en-IN")})` : ""}
                        {(it as any).rateUnit ? ` · Unit: ${String((it as any).rateUnit)}` : ""}
                      </p>
                      {(() => {
                        const vd = vendorDiscountOf(it);
                        const c = Number((it as any).finalDiscountPercent) || 0;
                        const sr0: any = ri !== undefined ? rates[ri] : rates.find((r) => r.vendor === (it.selectedVendor ?? ""));
                        const base = sr0?.rate !== undefined && vd > 0
                          ? round2(Number(sr0.rate) * (1 - vd / 100))
                          : null;
                        if (!(vd > 0 || c > 0)) return null;
                        return (
                          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                            {vd > 0 && (
                              <span>Vendor discount received: {vd}% off{base !== null ? ` · base ₹${base.toLocaleString("en-IN")}` : ""}</span>
                            )}
                            {c > 0 && (
                              <span>Customer discount quoted: {c}% off · final ₹{Number(it.finalRate).toLocaleString("en-IN")} (list ₹{listRateFromNet(Number(it.finalRate), c).toLocaleString("en-IN")})</span>
                            )}
                          </p>
                        );
                      })()}
                      {(() => {
                        const sr: any = ri !== undefined ? rates[ri] : rates.find((r) => r.vendor === (it.selectedVendor ?? ""));
                        const n = sr?.salesNote ? String(sr.salesNote).trim() : "";
                        const refs: any[] = sr?.references ?? [];
                        return (
                          <>
                            {n && <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">{n}</p>}
                            {refs.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {refs.map((m: any, mi: number) => (
                                  m.type === "video" ? (
                                    <video key={mi} src={m.url} controls preload="metadata" className="w-20 h-12 rounded-lg object-cover border border-[var(--border-card)] bg-black" />
                                  ) : m.type === "pdf" ? (
                                    <a key={mi} href={m.url} download={m.name || `vendor-ref-${mi + 1}.pdf`} className="px-2 py-1.5 rounded-lg border border-[var(--border-card)] bg-red-500/10 text-[10px] font-bold truncate max-w-[8rem]">Reference PDF</a>
                                  ) : (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img key={mi} src={m.url} alt={`Vendor reference ${mi + 1}`} className="w-12 h-12 rounded-lg object-cover border border-[var(--border-card)]" loading="lazy" decoding="async" />
                                  )
                                ))}
                              </div>
                            )}
                          </>
                        );
                      })()}
                      <p className="text-[10px] text-[var(--text-tertiary)]">Committed — sales sees this price.</p>
                      {/* Keep / Revise flag: Keep confirms the committed rate,
                          Revise unlocks the vendor list + margin to override
                          with another quote. One Save applies + re-stamps. */}
                      <div className="inline-flex rounded-lg border border-[var(--border-card)] overflow-hidden text-[11px] font-bold"
                        title="Keep confirms this rate — Revise unlocks the vendor list to override with another quote">
                        <button type="button"
                          onClick={() => {
                            setRevise((prev) => ({ ...prev, [i]: false }));
                          }}
                          className={`px-2.5 py-1.5 cursor-pointer border-0 ${!revise[i] ? "bg-emerald-600 text-white" : "bg-transparent text-[var(--text-tertiary)]"}`}>
                          {`Keep ₹${Number(it.finalRate).toLocaleString("en-IN")}`}
                        </button>
                        <button type="button" onClick={() => setRevise((prev) => ({ ...prev, [i]: true }))}
                          className={`px-2.5 py-1.5 cursor-pointer border-0 ${revise[i] ? "bg-indigo-600 text-white" : "bg-transparent text-[var(--text-tertiary)]"}`}>
                          Revise
                        </button>
                      </div>
                    </div>
                  ) : (
                  <>
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <div className="flex w-full flex-wrap items-center gap-1 sm:w-auto">
                      <input
                        value={discountInputs[i] ?? ""}
                        onChange={(e) => changeDiscount(i, e.target.value)}
                        placeholder="Customer disc. %"
                        title="Customer discount shown to Sales with the final price — it does not change the final price"
                        inputMode="decimal"
                        className="w-full px-2 py-2 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-emerald-500/40 sm:w-28 sm:py-1"
                      />
                      <span className="text-[11px] font-bold text-[var(--text-tertiary)]">% off</span>
                      {customerDiscount > 0 && (
                        <span className="px-2 py-1 rounded-lg bg-amber-500/10 text-amber-500 text-[10px] font-extrabold whitespace-nowrap">
                          Final ₹ required
                        </span>
                      )}
                    </div>
                    <div className="flex w-full overflow-hidden rounded-lg border border-[var(--border-card)] text-[11px] font-bold sm:w-auto">
                      <button type="button"
                        onClick={() => { if (!(customerDiscount > 0)) setModes((prev) => ({ ...prev, [i]: "percent" })); }}
                        disabled={customerDiscount > 0}
                        title={customerDiscount > 0 ? "Remove the customer discount to use % markup" : undefined}
                        className={`flex-1 px-2.5 py-2 border-0 sm:flex-none sm:py-1.5 ${customerDiscount > 0 ? "cursor-not-allowed opacity-40" : "cursor-pointer"} ${mode === "percent" ? "bg-indigo-600 text-white" : "bg-transparent text-[var(--text-tertiary)]"}`}>
                        % Markup
                      </button>
                      <button type="button"
                        onClick={() => setModes((prev) => ({ ...prev, [i]: "final" }))}
                        className={`flex-1 px-2.5 py-2 border-0 cursor-pointer sm:flex-none sm:py-1.5 ${mode === "final" ? "bg-indigo-600 text-white" : "bg-transparent text-[var(--text-secondary)]"}`}>
                        Final ₹
                      </button>
                    </div>
                    {mode === "percent" ? (
                      <div className="flex w-full items-center gap-1 sm:w-auto">
                        <input
                          value={pctInputs[i] ?? ""}
                          onChange={(e) => setPctInputs((prev) => ({ ...prev, [i]: e.target.value }))}
                          placeholder="30"
                          inputMode="decimal"
                          className="w-full px-2 py-2 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40 sm:w-20 sm:py-1"
                        />
                        <span className="text-[11px] font-bold text-[var(--text-tertiary)]">%</span>
                      </div>
                    ) : (
                      <input
                        id={`mgmt-final-${enquiry.id}-${i}`}
                        value={finalInputs[i] ?? ""}
                        onChange={(e) => setFinalInputs((prev) => ({ ...prev, [i]: e.target.value }))}
                        placeholder={customerDiscount > 0 ? "Final price ₹ (required)" : "Final price ₹"}
                        inputMode="decimal"
                        className="w-full px-2 py-2 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40 sm:w-32 sm:py-1"
                      />
                    )}
                    <span className={`w-full rounded-lg px-3 py-1.5 text-center text-sm font-extrabold sm:ml-auto sm:w-auto sm:text-left ${preview !== null ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-[var(--bg-input)] text-[var(--text-tertiary)]"}`}
                      title={wasRounded ? "Rounded up" : undefined}>
                      {preview !== null ? `Sales price ${fmtINR(preview)}${wasRounded ? " ↑" : ""}` : customerDiscount > 0 ? "Enter final ₹ (required)" : "Enter markup or final ₹"}
                    </span>
                  </div>
                  {customerDiscount > 0 && preview === null && (
                    <p className="text-[10px] font-semibold text-amber-400">
                      Enter final price — mandatory when a customer discount is set.
                    </p>
                  )}
                  {customerDiscount > 0 && preview !== null && (
                    <p className="text-[10px] font-semibold text-indigo-400">
                      Sales sees: final {fmtINR(preview)} · {customerDiscount}% off (list {fmtINR(listRateFromNet(preview, customerDiscount))})
                    </p>
                  )}
                  {mode === "percent" && preview !== null && computed && rate !== undefined && (
                    <p className="text-[10px] text-[var(--text-tertiary)]">
                      {fmtINR(rate)} + {fmtINR(computed.markup)} margin
                    </p>
                  )}
                  {mode === "final" && customerDiscount === 0 && preview !== null && computed && rate !== undefined && (
                    <p className="text-[10px] text-[var(--text-tertiary)]">
                      Margin vs vendor {fmtINR(rate)}: {fmtINR(computed.markup)}
                    </p>
                  )}
                  {ri !== undefined && (
                    <SalesExtras
                      unit={rateUnits[i] ?? (it as any).rateUnit ?? ""}
                      unitPlaceholder={String(rates[ri]?.size ?? "pc").slice(0, 24)}
                      onUnit={(v) => setRateUnits((prev) => ({ ...prev, [i]: v }))}
                      note={salesNotes[i] ?? (rates[ri] as any)?.salesNote ?? ""}
                      onNote={(v) => setSalesNotes((prev) => ({ ...prev, [i]: v }))}
                    />
                  )}
                  {(finalized || sent) && it.finalRate !== undefined && it.finalRate !== null && (
                    <span className="block text-[11px] text-[var(--text-tertiary)]">Locked at {fmtINR(it.finalRate)}</span>
                  )}
                  {openLoops(it, 'rates').length > 0 && (
                    <p className="text-[10px] font-semibold text-indigo-400">
                      Rates requested from procurement{openLoops(it, 'rates')[0]?.text && openLoops(it, 'rates')[0].text !== "requested" ? `: ${openLoops(it, 'rates')[0].text}` : "…"}
                    </p>
                  )}
                  {revise[i] && (
                    <button type="button" onClick={() => setRevise((prev) => ({ ...prev, [i]: false }))}
                      className="px-2.5 py-1.5 bg-transparent border-0 text-[11px] font-bold text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer">
                      Cancel revise — keep previous rate
                    </button>
                  )}
                  </>
                  )}
                </div>
                )}
                {(!locked || revise[i]) && (
                <div className="space-y-2 border-t border-[var(--border-card)] pt-2">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">Other actions</p>
                <div className="flex flex-wrap items-center gap-2">
                  {reqOpen === i ? (
                    <div className="w-full space-y-1.5 rounded-lg border border-dashed border-indigo-500/40 p-2 sm:min-w-[12rem] sm:flex-1">
                      <input
                        value={reqNote}
                        onChange={(e) => setReqNote(e.target.value)}
                        placeholder="What is wrong / which vendor? (optional)"
                        className="w-full px-2 py-1.5 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                      />
                      <div className="flex gap-2">
                        <button type="button" onClick={() => sendFlagNow(i)} disabled={flagBusy}
                          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] rounded-lg cursor-pointer border-0 disabled:opacity-50">
                          {flagBusy ? "Flagging…" : "Flag procurement"}
                        </button>
                        <button type="button" onClick={() => { setReqOpen(null); setReqNote(""); }}
                          className="px-3 py-1.5 font-bold text-[11px] rounded-lg cursor-pointer border-0 bg-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                          Cancel
                        </button>
                      </div>
                      <p className="text-[10px] text-[var(--text-tertiary)]">Sends immediately — procurement is flagged live, no Save needed. Existing quotes are kept.</p>
                    </div>
                  ) : (
                    <button type="button" onClick={() => { setReqOpen(i); setReqNote(""); }}
                      title="Quote is wrong or another vendor is needed — sends procurement a request immediately"
                      className="px-2.5 py-1.5 bg-sky-500/10 border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 font-bold text-[11px] rounded-lg cursor-pointer">
                      Ask procurement for another quote
                    </button>
                  )}
                  {openLoops(it, 'rates').length > 0 && (
                    <button type="button" onClick={() => withdrawFlagNow(i)} disabled={flagBusy}
                      className="px-2.5 py-1.5 bg-transparent border-0 text-[11px] font-bold text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50">
                      Withdraw request
                    </button>
                  )}
                  {/* Legacy exit only: items already marked internal can return
                      to procurement. Marking NEW items internal is removed —
                      everything flows through the procurement queue. */}
                  {it.internalRates && (
                    <button type="button" onClick={() => toggleInternal(i, false)}
                      title="Return this item to the procurement queue"
                      className="px-2.5 py-1.5 bg-transparent border border-violet-500/40 text-violet-400 hover:bg-violet-500/10 font-bold text-[11px] rounded-lg cursor-pointer">
                      Return to procurement
                    </button>
                  )}
                  {notAvailableOpen === i ? (
                    <div className="w-full space-y-1.5 rounded-lg border border-dashed border-[var(--border-card)] p-2 sm:min-w-[12rem] sm:flex-1">
                      <input
                        value={notAvailableReason}
                        onChange={(e) => setNotAvailableReason(e.target.value)}
                        placeholder="Reason not available (visible to sales)…"
                        className="w-full px-2 py-1.5 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-zinc-500/40"
                      />
                      <div className="flex gap-2">
                        <button type="button" onClick={() => handleNotAvailable(i)} disabled={flagBusy}
                          className="px-3 py-1.5 bg-zinc-600 hover:bg-zinc-500 text-white font-bold text-[11px] rounded-lg cursor-pointer border-0 disabled:opacity-50">
                          {flagBusy ? "Saving…" : "Mark not available"}
                        </button>
                        <button type="button" onClick={() => { setNotAvailableOpen(null); setNotAvailableReason(""); }}
                          className="px-3 py-1.5 font-bold text-[11px] rounded-lg cursor-pointer border-0 bg-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]">
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" onClick={() => { setNotAvailableOpen(i); setNotAvailableReason(""); }}
                      className="px-2.5 py-1.5 bg-transparent border border-[var(--border-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-input)] font-bold text-[11px] rounded-lg cursor-pointer">
                      Mark not available
                    </button>
                  )}
                </div>
                <LoopCards
                  item={it}
                  mode="management"
                  asksOnly
                  onOpen={(kind, text, media) => saveLoopItems(i, (x: any) => ({ ...x, loopOpen: { kind, text, media } }))}
                  onAnswer={(id, text, media) => loopAnswerNow(i, id, text, media)}
                  askKinds={["spec"]}
                  askLabels={{ spec: "Flag incorrect spec (ask sales)" }}
                  askButtonClass="bg-amber-500/10 border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                />
                </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="sticky bottom-0 z-10 -mx-3 mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:mx-0 md:mt-0 md:border-0 md:bg-transparent md:p-0">
        <button
          onClick={() => void doSave(false)}
          disabled={busy || !hasSavable || (locked && !canSaveLocked) || !!discountValidationError}
          className="min-h-11 flex-1 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-200 disabled:opacity-40 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 sm:flex-none"
        >
          {busy ? "Saving…" : revisingLocked ? "Save revised rate" : "Save rates"}
        </button>
        {(!locked || canSaveLocked) && actionableIdx.length > 0 && (
          <span className={`text-[11px] font-bold ${allDecided ? "text-emerald-400" : "text-[var(--text-tertiary)]"}`}>
            Decided {decidedCount} of {actionableIdx.length}
            {allDecided ? " — Save finalizes the rate." : " — Save now, decide the rest later."}
          </span>
        )}
        {(discountValidationError || saveError) && (
          <span className="text-[11px] font-semibold text-red-400">{discountValidationError || saveError}</span>
        )}
        {savedTick && !saveError && (
          <span className="text-[11px] font-extrabold text-emerald-400">Saved ✓</span>
        )}
        {(locked && !canSaveLocked) && (
          <span className="text-[11px] text-emerald-400 font-semibold">
            {sent ? "Sent to client — locked." : "Rates finalized — Sales sees them live."}
          </span>
        )}
      </div>
      {lightbox && <Lightbox images={lightbox.images} initialIndex={lightbox.index} image={null} onClose={() => setLightbox(null)} />}
    </div>
  );
}
