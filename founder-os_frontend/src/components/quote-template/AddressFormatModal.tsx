"use client";

import React, { useState } from "react";
import Modal from "@/components/Modal";
import { Button } from "@/components/ui";
import { DESIGN_TOKENS } from "@/core-quote/template";

export default function AddressFormatModal({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value || "{address}\nGSTIN: {gstin}");
  const preview = draft.split("\n").map((line) => line.replace(/\{([a-z_]+)\}/g, (m, k) => ({
    company_name: "Brindavan Udyog India", address: "Plot 14, Industrial Estate, Nashik 422007", gstin: "27ABCDE1234F1Z5",
    phone: "+91 98220 00000", email: "sales@brindavan.example", website: "brindavan.example",
  } as Record<string, string>)[k] ?? m)).filter((l) => l.trim());
  return (
    <Modal title="Company address format" subtitle="Use tokens; one line per row. Empty tokens drop the line." onClose={onClose}>
      <div className="flex flex-wrap gap-1.5">
        {DESIGN_TOKENS.filter((t) => ["{company_name}", "{address}", "{gstin}", "{phone}", "{email}", "{website}"].includes(t)).map((t) => (
          <button key={t} type="button" onClick={() => setDraft((d) => `${d}${d && !d.endsWith("\n") ? "\n" : ""}${t}`)} className="rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 font-mono text-[10px] text-[var(--text-secondary)] hover:border-[var(--color-brand-indigo)]">{t}</button>
        ))}
      </div>
      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={5} maxLength={600} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2.5 font-mono text-[11px] text-[var(--text-primary)]" />
      <div className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-3">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Preview</div>
        {preview.length ? preview.map((l, i) => <div key={i} className="text-[11px] leading-relaxed text-[var(--text-secondary)]">{l}</div>) : <div className="text-[11px] text-[var(--text-tertiary)]">No lines</div>}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
        <Button variant="primary" size="sm" onClick={() => onSave(draft)}>Use format</Button>
      </div>
    </Modal>
  );
}