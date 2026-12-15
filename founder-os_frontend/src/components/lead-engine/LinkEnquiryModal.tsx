"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import Modal from "@/components/Modal";
import type { CaptureLead } from "@/lead-engine/types";
import { linkCaptureLead, searchEnquiries, type EnquiryHit } from "@/lead-engine/api";

const inputClass = "w-full rounded-[var(--radius-sm)] border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]";

// Link a New lead to an existing enquiry — the lead becomes Qualified.
export default function LinkEnquiryModal({ lead, onClose, onSaved }: {
  lead: CaptureLead;
  onClose: () => void;
  onSaved: (enquiryId: string) => void;
}) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<EnquiryHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const term = q.trim();
    if (term.length < 2) { setHits([]); setSearching(false); return; }
    setSearching(true);
    timer.current = setTimeout(() => {
      searchEnquiries(term)
        .then(setHits)
        .catch(() => setHits([]))
        .finally(() => setSearching(false));
    }, 250);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [q]);

  const link = async (enquiryId: string) => {
    if (busy) return;
    setBusy(true); setErr("");
    try {
      await linkCaptureLead(lead.id, enquiryId);
      onSaved(enquiryId);
      onClose();
    } catch (e: any) {
      setErr(e?.message || "Could not link the enquiry");
    } finally { setBusy(false); }
  };

  return (
    <Modal title={`Link ${lead.leadNo || "lead"} to an enquiry`} subtitle="The lead becomes Qualified on the linked enquiry." onClose={onClose}>
      <div className="space-y-3 p-5">
        <input className={inputClass} value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Type Enquiry No., client or item… (min 2 chars)" autoFocus />
        {searching ? <p className="text-xs text-[var(--text-tertiary)]">Searching…</p> : null}
        {err ? <p className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}
        <ul className="max-h-64 space-y-1 overflow-y-auto">
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" disabled={busy} onClick={() => void link(h.id)}
                className="w-full cursor-pointer rounded-lg border border-transparent px-3 py-2 text-left hover:border-[var(--border-card)] hover:bg-[var(--bg-input)] disabled:opacity-50">
                <span className="block text-xs font-bold text-[var(--text-primary)]">{h.label}</span>
                {h.sub ? <span className="block truncate text-[11px] text-[var(--text-secondary)]">{h.sub}</span> : null}
              </button>
            </li>
          ))}
        </ul>
        {!searching && q.trim().length >= 2 && hits.length === 0 ? (
          <p className="text-xs text-[var(--text-tertiary)]">No enquiries match — create a new one instead.</p>
        ) : null}
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
        </div>
      </div>
    </Modal>
  );
}
