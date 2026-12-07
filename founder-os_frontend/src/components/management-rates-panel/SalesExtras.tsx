"use client";

// Unit + note that travel to sales with the final rate. Folded by default on
// the management pricing card (2026-12-07): the summary line shows what will
// be sent, one click opens the two fields. Values stay owned by the panel.
import { useState } from "react";

const input = "w-full px-2.5 py-2 rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-indigo-500/40";

export default function SalesExtras({ unit, unitPlaceholder, onUnit, note, onNote }: {
  unit: string;
  unitPlaceholder: string;
  onUnit: (v: string) => void;
  note: string;
  onNote: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const summary = [`Unit: ${unit || unitPlaceholder}`, note.trim() ? `Note: ${note.trim().split("\n")[0].slice(0, 80)}` : "No note"].join(" · ");
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-lg border border-dashed border-[var(--border-card)] bg-transparent px-2.5 py-1.5 text-left text-[11px] cursor-pointer hover:bg-[var(--bg-input)]">
        <span className="font-bold text-[var(--text-secondary)]">Sent to sales with the rate</span>
        <span className="min-w-0 flex-1 truncate text-[var(--text-tertiary)]">{summary}</span>
        <span className="font-bold text-indigo-500">Edit</span>
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-[var(--border-card)] p-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">Sent to sales with the rate</span>
        <button type="button" onClick={() => setOpen(false)} className="bg-transparent border-0 text-[11px] font-bold text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer">Done</button>
      </div>
      <label className="block space-y-1">
        <span className="block text-[10px] font-bold text-[var(--text-secondary)]">Unit (defaults to the quote&apos;s size)</span>
        <input value={unit} onChange={(e) => onUnit(e.target.value.slice(0, 24))} placeholder={unitPlaceholder} className={input} />
      </label>
      <label className="block space-y-1">
        <span className="block text-[10px] font-bold text-[var(--text-secondary)]">Note for sales (procurement&apos;s draft shows here)</span>
        <textarea value={note} onChange={(e) => onNote(e.target.value)} rows={2}
          placeholder="Delivery terms, warranty, validity…" className={`${input} resize-y`} />
      </label>
    </div>
  );
}

/** Numbered step heading on the pricing card. */
export function StepLabel({ n, text }: { n: number; text: string }) {
  return (
    <p className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 text-[9px] text-white">{n}</span>
      {text}
    </p>
  );
}
