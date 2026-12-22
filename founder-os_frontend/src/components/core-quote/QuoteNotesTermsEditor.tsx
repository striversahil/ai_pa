"use client";

// QuoteNotesTermsEditor — the customer-visible notes + terms block.
//
// Shared by the quotation and the sales-order "Edit Details" editors: a blank
// box means "use the template default", which is exactly what both documents
// print (document.ts#buildQuoteDocument falls back to the template text).
import React from "react";

const INPUT = "w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo";
const LABEL = "text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]";

export default function QuoteNotesTermsEditor({
  notes, terms, onNotes, onTerms, notesPlaceholder, termsPlaceholder,
}: {
  notes: string;
  terms: string;
  onNotes: (v: string) => void;
  onTerms: (v: string) => void;
  notesPlaceholder?: string;
  termsPlaceholder?: string;
}) {
  return (
    <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
      <h4 className={LABEL}>Customer Notes &amp; Terms</h4>
      <div className="grid gap-2 md:grid-cols-2">
        <label className="block">
          <span className={LABEL}>Notes (blank = template default)</span>
          <textarea rows={3} className={INPUT} value={notes} onChange={(e) => onNotes(e.target.value)} placeholder={notesPlaceholder || "Customer notes"} />
        </label>
        <label className="block">
          <span className={LABEL}>Terms (blank = template default)</span>
          <textarea rows={3} className={INPUT} value={terms} onChange={(e) => onTerms(e.target.value)} placeholder={termsPlaceholder || "Terms & conditions"} />
        </label>
      </div>
    </section>
  );
}