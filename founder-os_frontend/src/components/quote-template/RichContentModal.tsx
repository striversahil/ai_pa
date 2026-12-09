"use client";

import React, { useRef, useState } from "react";
import { Bold, Italic, List, Underline } from "lucide-react";
import Modal from "@/components/Modal";
import { Button } from "@/components/ui";
import { sanitizeRichHtml, DESIGN_TOKENS } from "@/core-quote/template";

export default function RichContentModal({ title, value, onClose, onSave }: { title: string; value: string; onClose: () => void; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value || "");
  const area = useRef<HTMLTextAreaElement>(null);
  const wrap = (before: string, after = before) => {
    const el = area.current;
    if (!el) return;
    const a = el.selectionStart; const b = el.selectionEnd;
    const next = `${draft.slice(0, a)}${before}${draft.slice(a, b)}${after}${draft.slice(b)}`;
    setDraft(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + before.length, b + before.length); });
  };
  const insert = (text: string) => setDraft((d) => `${d}${d ? " " : ""}${text}`);
  return (
    <Modal title={title} subtitle="Letterhead text only — bold, italic, underline, lists and line breaks." onClose={onClose} wide>
      <div className="flex flex-wrap gap-1">
        <button type="button" onClick={() => wrap("<b>", "</b>")} className="rounded border border-[var(--border-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]" aria-label="Bold"><Bold size={13} /></button>
        <button type="button" onClick={() => wrap("<i>", "</i>")} className="rounded border border-[var(--border-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]" aria-label="Italic"><Italic size={13} /></button>
        <button type="button" onClick={() => wrap("<u>", "</u>")} className="rounded border border-[var(--border-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]" aria-label="Underline"><Underline size={13} /></button>
        <button type="button" onClick={() => insert("<br>")} className="rounded border border-[var(--border-card)] px-2 py-1 text-[10px] font-semibold text-[var(--text-secondary)]">Line break</button>
        <button type="button" onClick={() => insert("<ul><li>Item</li></ul>")} className="rounded border border-[var(--border-card)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]" aria-label="List"><List size={13} /></button>
      </div>
      <textarea ref={area} value={draft} onChange={(e) => setDraft(e.target.value)} rows={7} maxLength={20000} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]" />
      <div className="flex flex-wrap gap-1.5">
        {DESIGN_TOKENS.map((t) => <button key={t} type="button" onClick={() => insert(t)} className="rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 font-mono text-[10px] text-[var(--text-secondary)]">{t}</button>)}
      </div>
      <div className="rounded-lg border border-[var(--border-card)] bg-white p-3 text-slate-800">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Preview</div>
        <div className="space-y-1 text-[12px] [&_ul]:list-disc [&_ul]:pl-5" dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(draft) }} />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
        <Button variant="primary" size="sm" onClick={() => onSave(sanitizeRichHtml(draft))}>Use content</Button>
      </div>
    </Modal>
  );
}