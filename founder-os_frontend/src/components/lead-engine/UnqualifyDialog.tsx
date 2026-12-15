"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import Modal from "@/components/Modal";
import type { CaptureLead } from "@/lead-engine/types";
import { unqualifyCaptureLead } from "@/lead-engine/api";

const inputClass = "w-full rounded-[var(--radius-sm)] border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]";

// Marking a New lead unqualified is terminal — the remark is mandatory
// (server-enforced, shown inline) and stays on the row as the record.
export default function UnqualifyDialog({ lead, onClose, onSaved }: {
  lead: CaptureLead;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const save = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      await unqualifyCaptureLead(lead.id, remark.trim());
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(e?.message || "Could not mark unqualified");
    } finally { setBusy(false); }
  };

  return (
    <Modal title={`Mark ${lead.leadNo || "lead"} unqualified`} subtitle="Terminal — an unqualified lead can never be reopened." onClose={onClose}>
      <div className="space-y-3 p-5">
        <p className="text-xs text-[var(--text-secondary)]">
          Write why this lead is not worked. The remark is required and stays on the row.
        </p>
        <textarea className={inputClass} value={remark} onChange={(e) => setRemark(e.target.value)} rows={3} maxLength={500}
          placeholder="e.g. Wrong number, no response after 3 calls…" autoFocus />
        {err ? <p className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="danger" onClick={save} disabled={busy || !remark.trim()}>{busy ? "Saving…" : "Mark unqualified"}</Button>
        </div>
      </div>
    </Modal>
  );
}
