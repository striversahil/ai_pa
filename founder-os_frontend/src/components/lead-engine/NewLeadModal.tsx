"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import Modal from "@/components/Modal";
import type { CaptureLead, CaptureStage } from "@/lead-engine/types";
import { createCaptureLead, updateCaptureLead, type NewLeadInput } from "@/lead-engine/api";

const inputClass = "w-full rounded-[var(--radius-sm)] border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]";

// New Lead Engine intake (manual). Create always lands in New; edits keep
// the same modal. Qualified rows are read-only — edit through the enquiry.
export default function NewLeadModal({ lead, onClose, onSaved }: {
  lead?: CaptureLead | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!lead && lead.stage === "new";
  const [form, setForm] = useState<NewLeadInput>({
    clientCompany: lead?.clientCompany ?? "",
    contactName: lead?.contactName ?? "",
    contactPhone: lead?.contactPhone ?? "",
    contactEmail: lead?.contactEmail ?? "",
    location: lead?.location ?? "",
    productText: lead?.productText ?? "",
    qtyText: lead?.qtyText ?? "",
    expectedRateAmount: lead?.expectedRateAmount ?? null,
    sourceName: lead?.sourceName ?? "",
    sourceRaw: lead?.sourceRaw ?? "",
    note: "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const set = (k: keyof NewLeadInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: k === "expectedRateAmount" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value }));

  const save = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      if (editing && lead) await updateCaptureLead(lead.id, form);
      else await createCaptureLead(form);
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(e?.message || "Could not save the lead");
    } finally { setBusy(false); }
  };

  return (
    <Modal title={editing ? `Edit ${lead?.leadNo || "lead"}` : "New lead"} subtitle={editing ? "Only New leads can be edited." : "Lands in Quick Capture as New."} onClose={onClose}>
      <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Company</span>
          <input className={inputClass} value={form.clientCompany ?? ""} onChange={set("clientCompany")} maxLength={200} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Contact name</span>
          <input className={inputClass} value={form.contactName ?? ""} onChange={set("contactName")} maxLength={120} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Phone</span>
          <input className={inputClass} value={form.contactPhone ?? ""} onChange={set("contactPhone")} maxLength={40} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Email</span>
          <input className={inputClass} value={form.contactEmail ?? ""} onChange={set("contactEmail")} maxLength={160} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Location</span>
          <input className={inputClass} value={form.location ?? ""} onChange={set("location")} maxLength={200} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Source</span>
          <input className={inputClass} value={form.sourceName ?? ""} onChange={set("sourceName")} maxLength={60} placeholder="TL · Referral · IndiaMART…" />
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Product / requirement</span>
          <textarea className={inputClass} value={form.productText ?? ""} onChange={set("productText")} rows={3} maxLength={2000} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Qty</span>
          <input className={inputClass} value={form.qtyText ?? ""} onChange={set("qtyText")} maxLength={120} />
        </label>
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Expected rate (₹)</span>
          <input className={inputClass} type="number" min={0} value={form.expectedRateAmount ?? ""} onChange={set("expectedRateAmount")} />
        </label>
        {!editing && (
          <label className="block sm:col-span-2">
            <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Note</span>
            <textarea className={inputClass} value={form.note ?? ""} onChange={set("note")} rows={2} maxLength={500} />
          </label>
        )}
        {err ? <p className="text-xs font-semibold text-[var(--color-danger)] sm:col-span-2">{err}</p> : null}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Capture lead"}</Button>
        </div>
      </div>
    </Modal>
  );
}
