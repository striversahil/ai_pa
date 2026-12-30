"use client";

// QuoteDraftEditor — the four quotation sections shared by Create, Return to
// Quote Stage review and Edit Details. Presentational: the host owns the draft.
import React, { useMemo } from "react";
import ClientSearchPicker from "@/components/sales-controller-panel/ClientSearchPicker";
import type { ClientSearchHit } from "@/client-link/api";
import { computeTotals, round2 } from "@/core-quote/document";
import { chargesPatch } from "@/core-quote/charges";
import type { QuoteDraft } from "@/core-quote/draft";
import type { QuoteTemplate } from "@/core-quote/types";
import QuoteItemEditor from "./QuoteItemEditor";
import QuoteChargesEditor from "./QuoteChargesEditor";
import QuoteNotesTermsEditor from "./QuoteNotesTermsEditor";

const INPUT = "w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo";
const LABEL = "text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]";

export default function QuoteDraftEditor({
  draft, onChange, template, picker, onPickCustomer, busy = false,
}: {
  draft: QuoteDraft;
  onChange: (next: QuoteDraft) => void;
  template: QuoteTemplate;
  picker: ClientSearchHit | null;
  onPickCustomer: (hit: ClientSearchHit | null) => void | Promise<void>;
  busy?: boolean;
}) {
  const { header, charges, items } = draft;
  const setHeader = (patch: Partial<QuoteDraft["header"]>) => onChange({ ...draft, header: { ...header, ...patch } });
  const chargesObj = useMemo(() => chargesPatch(charges), [charges]);
  const live = useMemo(() => computeTotals(items, chargesObj), [items, chargesObj]);
  const baseForRound = useMemo(() => computeTotals(items, { ...chargesObj, roundOff: 0 }), [items, chargesObj]);
  const autoRound = round2(Math.round(baseForRound.total) - baseForRound.total);

  return (
    <div className="space-y-4">
      <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
        <h4 className={LABEL}>Customer &amp; Addresses</h4>
        <ClientSearchPicker value={picker} onChange={(hit) => void onPickCustomer(hit)} disabled={busy} />
        {header.customerUnitName ? (
          <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">Unit / location: {header.customerUnitName}</p>
        ) : null}
        <div className="grid gap-2 md:grid-cols-2">
          <label className="block"><span className={LABEL}>Client name</span><input className={INPUT} value={header.clientName} onChange={(e) => setHeader({ clientName: e.target.value })} /></label>
          <label className="block"><span className={LABEL}>Contact name</span><input className={INPUT} value={header.contactName} onChange={(e) => setHeader({ contactName: e.target.value })} /></label>
          <label className="block"><span className={LABEL}>Phone</span><input className={INPUT} value={header.contactPhone} onChange={(e) => setHeader({ contactPhone: e.target.value })} /></label>
          <label className="block"><span className={LABEL}>Email</span><input className={INPUT} value={header.contactEmail} onChange={(e) => setHeader({ contactEmail: e.target.value })} /></label>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <label className="block"><span className={LABEL}>Billing address</span><textarea rows={3} className={INPUT} value={header.billingAddress} onChange={(e) => setHeader({ billingAddress: e.target.value })} /></label>
          <label className="block"><span className={LABEL}>Shipping address</span><textarea rows={3} className={INPUT} value={header.shipAddress} onChange={(e) => setHeader({ shipAddress: e.target.value })} /></label>
        </div>
      </section>

      <section className="space-y-2">
        <h4 className={LABEL}>Items &amp; Sections</h4>
        <QuoteItemEditor
          items={items}
          onChange={(next) => onChange({ ...draft, items: next })}
          labels={template.columnLabels}
          gstMode={template.gstMode}
          defaultGst={template.defaultGstPct}
          showSummary={false}
        />
      </section>

      <QuoteChargesEditor charges={charges} onChange={(next) => onChange({ ...draft, charges: next })} live={live} autoRound={autoRound} />

      <QuoteNotesTermsEditor
        notes={header.notes}
        terms={header.terms}
        onNotes={(next) => setHeader({ notes: next })}
        onTerms={(next) => setHeader({ terms: next })}
        notesPlaceholder={template.design?.other?.notes?.text || "Customer notes"}
        termsPlaceholder={template.terms || template.design?.other?.terms?.text || "Terms & conditions"}
      />
    </div>
  );
}
