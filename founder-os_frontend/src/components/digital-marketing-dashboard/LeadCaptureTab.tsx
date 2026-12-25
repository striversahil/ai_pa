"use client";

// LeadCaptureTab — manual digital lead → Sales Quick Capture (New).
// Source is mandatory: Marketing (Email/WhatsApp/Meta) or B2B platforms.
import { useState } from "react";
import { Button } from "@/components/ui";
import { B2B_SOURCES, MARKETING_SOURCES } from "@/digital-marketing/sources";
import { createDigitalLeadCapture } from "@/digital-marketing/api";

const inputClass = "w-full rounded-[var(--radius-sm)] border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]";

export default function LeadCaptureTab({ onSaved }: { onSaved: () => void }) {
  const [sourceName, setSourceName] = useState("");
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");

  const save = async () => {
    if (busy) return;
    if (!sourceName) { setErr("Select the marketing / B2B source."); return; }
    if (!rawText.trim()) { setErr("Write the lead as it came in."); return; }
    setBusy(true); setErr(""); setSaved("");
    try {
      await createDigitalLeadCapture({ sourceName, rawText: rawText.trim() });
      setRawText("");
      setSaved("Captured in Sales → Lead Engine → Quick Capture.");
      onSaved();
    } catch (e: any) {
      setErr(e?.message || "Could not save the lead");
    } finally { setBusy(false); }
  };

  return (
    <div className="max-w-2xl space-y-3 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
      <div>
        <h3 className="text-sm font-extrabold text-[var(--text-primary)]">Lead Capture</h3>
        <p className="mt-0.5 text-[11px] text-[var(--text-tertiary)]">
          Lands as a New lead in Sales → Lead Engine → Quick Capture, assigned to the Sales Head.
        </p>
      </div>
      <label className="block">
        <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">Source <span className="text-rose-500">*</span></span>
        <select value={sourceName} onChange={(e) => setSourceName(e.target.value)} className={inputClass}>
          <option value="">Select source…</option>
          <optgroup label="Marketing">
            {MARKETING_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
          </optgroup>
          <optgroup label="B2B">
            {B2B_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
          </optgroup>
        </select>
      </label>
      <label className="block">
        <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">Lead / original request</span>
        <textarea
          className={`${inputClass} min-h-[140px]`}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={6}
          maxLength={2000}
          placeholder={"e.g. Rajdhani Flour Mill — 24GG Milling Fabric 136cm 50 mtr…"}
        />
      </label>
      {err ? <p className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}
      {saved ? <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{saved}</p> : null}
      <div className="flex justify-end">
        <Button variant="primary" onClick={save} disabled={busy || !sourceName || !rawText.trim()}>
          {busy ? "Saving…" : "Capture lead"}
        </Button>
      </div>
    </div>
  );
}
