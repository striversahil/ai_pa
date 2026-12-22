"use client";

// SoEditDetails — the dispatch floor's "Edit Details" editor.
//
// The quotation's editor, minus its Customer & Addresses block: addresses stay
// on the normal dispatch view (they have their own floor edit + marker). What
// is here is the DOCUMENT the client receives —
//   • Items & Sections           (name, description, qty, unit, net rate, GST)
//   • Discounts, Packaging & Forwarding & Round-off
//   • Customer Notes & Terms
// plus the mandatory reason (≥10 chars) that becomes the audit trail.
//
// Rules are NOT re-implemented here: `crm/lifecycle.ts#validateDetailsEdit`
// (mirror of the server) decides, and the Save button simply reflects it.
import React, { useMemo, useState } from "react";
import { money, computeTotals, round2 } from "@/core-quote/document";
import { chargesFrom, chargesPatch, type ChargesDraft } from "@/core-quote/charges";
import type { QuoteColumnLabels } from "@/core-quote/types";
import QuoteItemEditor from "@/components/core-quote/QuoteItemEditor";
import QuoteChargesEditor from "@/components/core-quote/QuoteChargesEditor";
import QuoteNotesTermsEditor from "@/components/core-quote/QuoteNotesTermsEditor";
import { ReasonBox } from "./ReasonBox";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import type { CrmOrder } from "../types";
import { anyLineDispatched, headerMoneyChanged, impliedGstPct } from "../details";
import { validateDetailsEdit } from "../lifecycle";
import {
  diffEditorItems,
  hasDetailsChanges,
  lockedLineIds,
  toEditorItems,
  type SoDetailsPayload,
  type SoEditorItem,
} from "../item-adapter";

/** Column labels the quote template would print — a sales order uses the same
 *  sheet, and these are its defaults when no template was loaded yet. */
const DEFAULT_LABELS: QuoteColumnLabels = {
  no: "#", name: "Item", rate: "Rate", qty: "Qty", gst: "GST %", amount: "Amount",
};

export interface SoDetailsSave {
  payload: SoDetailsPayload;
  header: {
    txDiscountMode: string;
    txDiscountKind: string;
    txDiscountValue: number;
    shippingCharge: number;
    shippingGstPct: number;
    roundOff: number;
    notes: string;
    terms: string;
  };
  reason: string;
}

export default function SoEditDetails({
  order, busy, labels = DEFAULT_LABELS, onSave, onClose,
}: {
  order: CrmOrder;
  busy: boolean;
  labels?: QuoteColumnLabels;
  onSave: (save: SoDetailsSave) => Promise<void> | void;
  onClose: () => void;
}) {
  const items = order.items || [];
  // A legacy order (no per-line tax) prints one blended GST rate; the editor
  // shows that same rate so its total equals the sheet the client receives.
  const implied = useMemo(() => impliedGstPct(order as any, items), [order, items]);
  const defaultGst = Number(order.shippingGstPct) || 18;
  const [drafts, setDrafts] = useState<SoEditorItem[]>(() => toEditorItems(items, implied));
  const [charges, setCharges] = useState<ChargesDraft>(() => chargesFrom(order as any, defaultGst));
  const [notes, setNotes] = useState(order.notes ?? "");
  const [terms, setTerms] = useState(order.terms ?? "");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");

  const chargesObj = useMemo(() => chargesPatch(charges), [charges]);
  const live = useMemo(() => computeTotals(drafts, chargesObj), [drafts, chargesObj]);
  const base = useMemo(() => computeTotals(drafts, { ...chargesObj, roundOff: 0 }), [drafts, chargesObj]);
  const autoRound = round2(Math.round(base.total) - base.total);

  const headerLocked = anyLineDispatched(items);
  const locked = useMemo(() => lockedLineIds(items), [items]);
  const currentHeader = useMemo(() => ({
    txDiscountMode: order.txDiscountMode || "before_tax",
    txDiscountKind: order.txDiscountKind || "pct",
    txDiscountValue: Number(order.txDiscountValue) || 0,
    shippingCharge: Number(order.shippingCharge) || 0,
    shippingGstPct: Number(order.shippingGstPct) || 0,
    roundOff: Number(order.roundOff) || 0,
  }), [order]);

  const header = useMemo(() => ({ ...chargesObj, notes, terms }), [chargesObj, notes, terms]);
  const headerDiffers =
    headerMoneyChanged(currentHeader, header) ||
    notes !== (order.notes ?? "") ||
    terms !== (order.terms ?? "");

  const payload = useMemo(() => diffEditorItems(items, drafts, implied), [items, drafts, implied]);
  const check = useMemo(
    () => validateDetailsEdit({ items, currentHeader, header, reason, ...payload }),
    [items, currentHeader, header, reason, payload],
  );
  const dirty = headerDiffers || hasDetailsChanges(payload, headerDiffers);
  useUnsavedWork(`so-edit:${order.id}`, dirty && !busy);
  const canSave = dirty && check.ok && !busy;

  const save = async () => {
    if (!check.ok) { setErr(check.message); return; }
    setErr("");
    try {
      await onSave({ payload, header, reason: reason.trim() });
    } catch (e: any) {
      setErr(String(e?.message || "Save failed"));
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
          Edit details — the sales-order document
        </h3>
        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
          Billing &amp; shipping address are edited on the dispatch view.
        </span>
      </div>

      <section className="space-y-2">
        <h4 className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Items &amp; Sections</h4>
        <QuoteItemEditor
          items={drafts}
          onChange={(next) => setDrafts(next as SoEditorItem[])}
          labels={labels}
          gstMode="exclusive"
          defaultGst={defaultGst}
          showSummary={false}
          showDiscount={false}
          editableMedia={false}
          showRateSource={false}
          lockedItems={locked}
        />
        {implied > 0 ? (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            Legacy order: one blended GST of {implied}% applies to the lines that carry none — saving a money change
            writes it onto those lines so the sheet and the order value agree.
          </p>
        ) : null}
      </section>

      <QuoteChargesEditor charges={charges} onChange={setCharges} live={live} autoRound={autoRound} disabled={headerLocked} />

      <QuoteNotesTermsEditor
        notes={notes}
        terms={terms}
        onNotes={setNotes}
        onTerms={setTerms}
        notesPlaceholder="Customer notes"
        termsPlaceholder="Terms & conditions"
      />

      <div className="rounded-xl border border-[var(--border-card)] bg-white/60 p-3 dark:bg-zinc-900/40">
        <ReasonBox label="Why did the document change?" value={reason} onChange={setReason} />
        <p className="mt-1 text-[10px] text-zinc-500 dark:text-zinc-400">
          Saved as the client-confirmed audit trail — at least 10 characters.
        </p>
      </div>

      {!check.ok && reason.trim().length >= 10 ? (
        <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400">{check.message}</p>
      ) : null}
      {err ? <p className="text-[11px] font-bold text-rose-500">{err}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Document total <b className="tabular-nums text-zinc-800 dark:text-zinc-100">{money(live.total)}</b>
        </p>
        <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 md:min-h-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => { void save(); }}
            disabled={!canSave}
            className="min-h-11 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-zinc-300 dark:disabled:bg-zinc-800 md:min-h-0"
          >
            {busy ? "Saving…" : "Save details"}
          </button>
        </div>
      </div>
    </div>
  );
}