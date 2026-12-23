"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ui";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";

// Deleting keeps the enquiry: its Quick Capture moves to Unqualified with this
// remark. The server decides whether the remark is valid; its message shows here.
export default function DeleteEnquiryDialog({ label, onDelete, onCancel }: {
  label: string;
  onDelete: (remark: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useUnsavedWork("enquiry-delete-remark", !!remark.trim());

  const confirm = async () => {
    setBusy(true); setErr("");
    try {
      await onDelete(remark.trim());
      onCancel();
    } catch (e: any) {
      setErr(e?.message || "Could not delete this enquiry");
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open
      title="Delete enquiry?"
      confirmLabel="Delete"
      busy={busy}
      confirmDisabled={!remark.trim()}
      message={<>
        <span className="block"><span className="font-semibold">{label}</span> leaves every list and moves to Quick Capture → Unqualified with your remark. Nothing is erased.</span>
        <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} maxLength={500} autoFocus
          aria-label="Reason for deleting" placeholder="Why is it being deleted? e.g. Duplicate of enquiry No 4"
          className="mt-3 w-full rounded-[var(--radius-sm)] border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]" />
        {err && <span className="mt-1 block font-semibold text-[var(--color-danger)]">{err}</span>}
      </>}
      onCancel={() => { if (!busy) onCancel(); }}
      onConfirm={() => void confirm()}
    />
  );
}
