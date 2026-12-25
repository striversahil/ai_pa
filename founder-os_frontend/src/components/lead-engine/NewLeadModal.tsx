"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import Modal from "@/components/Modal";
import SourcePicker, { isMarketingChannel } from "@/components/enquiry-modal/source-picker";
import type { CaptureLead } from "@/lead-engine/types";
import { createCaptureLead, updateCaptureLead, type NewLeadInput } from "@/lead-engine/api";

const inputClass = "w-full rounded-[var(--radius-sm)] border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]";

// New Lead Engine intake: source + the exact raw language, nothing else.
// Create always lands in New; edits keep the same two fields. Qualified rows
// are read-only — edit through the enquiry. Marketing is not offered here —
// digital leads enter through ap_flow or the Digital Marketing Lead Capture
// tab; a digital lead edited here keeps its original source.
const SALES_SOURCES = ["TL", "Incoming", "B2B", "Field Staff"];

export default function NewLeadModal({ lead, onClose, onSaved }: {
  lead?: CaptureLead | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!lead && lead.stage === "new";
  const initSource = editing ? (lead?.sourceName ?? "TL") : "TL";
  const lockedSource = editing && lead?.sourceName && !SALES_SOURCES.includes(lead.sourceName) ? lead.sourceName : "";
  const [group, setGroup] = useState(() => (lockedSource ? "TL" : (isMarketingChannel(initSource) || initSource === "Marketing" ? "Marketing" : initSource)));
  const [channel, setChannel] = useState(() => (isMarketingChannel(initSource) ? initSource : ""));
  const [rawText, setRawText] = useState(() => lead?.rawText ?? lead?.productText ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const sourceName = lockedSource || (group === "Marketing" ? channel : group);

  const save = async () => {
    if (busy) return;
    if (!lockedSource && group === "Marketing" && !isMarketingChannel(sourceName)) {
      setErr("Select a source.");
      return;
    }
    if (!rawText.trim()) {
      setErr("Write the lead as it came in.");
      return;
    }
    setBusy(true); setErr("");
    try {
      const input: NewLeadInput = { sourceName, sourceRaw: sourceName, rawText: rawText.trim() };
      if (editing && lead) await updateCaptureLead(lead.id, input);
      else await createCaptureLead(input);
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(e?.message || "Could not save the lead");
    } finally { setBusy(false); }
  };

  return (
    <Modal title={editing ? `Edit ${lead?.leadNo || "lead"}` : "New lead"} subtitle={editing ? "Only New leads can be edited." : "Source + the lead in its own words. Lands in Quick Capture as New."} onClose={onClose}>
      <div className="space-y-3 p-5">
        {lockedSource ? (
          <div className="space-y-1">
            <span className="block text-[10px] font-bold text-[var(--text-secondary)] uppercase tracking-wider">Source</span>
            <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3.5 py-2.5 text-sm font-semibold text-[var(--text-primary)]">
              {lockedSource} <span className="ml-1 text-[10px] font-medium text-[var(--text-tertiary)]">digital source (read-only)</span>
            </div>
          </div>
        ) : (
          <SourcePicker
            group={group}
            channel={channel}
            onGroup={(v) => { setGroup(v); if (v !== "Marketing") setChannel(""); }}
            onChannel={setChannel}
            error={null}
            allowMarketing={false}
          />
        )}
        <label className="block">
          <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Lead / original request</span>
          <textarea
            className={`${inputClass} min-h-[140px]`}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={6}
            maxLength={2000}
            placeholder={"e.g. Rajdhani Flour Mill — 24GG Milling Fabric 136cm 50 mtr…"}
            autoFocus
          />
        </label>
        {err ? <p className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={save} disabled={busy || !rawText.trim()}>{busy ? "Saving…" : editing ? "Save changes" : "Capture lead"}</Button>
        </div>
      </div>
    </Modal>
  );
}
