"use client";

// QuoteNotes — daily follow-up notes on a quotation (newest first) + the
// status lines (issued / sent / accepted …). Same composer feel as Follow up:
// Enter saves, Shift+Enter breaks the line.
import React, { useState } from "react";
import { Send } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { istDate } from "@/core-quote/document";
import type { QuoteComment } from "@/core-quote/types";

const MAX = 2000; // mirror: backend modules/core-quote/pure.ts#MAX_NOTE_CHARS

function at(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const time = new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return `${istDate(iso)} ${time}`;
}

export default function QuoteNotes({ comments, onAdd, linkedToZoho }: { comments: QuoteComment[]; onAdd: (text: string) => Promise<unknown>; linkedToZoho: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true); setErr(""); setText("");
    try { await onAdd(t); } catch (x: any) { setText(t); setErr(x?.message || "Could not save the note"); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-2">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, MAX))}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }}
        rows={3}
        placeholder="Today's follow-up: client response, next step, date… (Enter to save)"
        className="w-full resize-y rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-3 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo"
      />
      <div className="flex items-center gap-2">
        {err ? <p className="text-[11px] text-[var(--color-danger)]">{err}</p> : (
          <p className="text-[11px] text-[var(--text-tertiary)]">{linkedToZoho ? "Linked to the Zoho estimate — notes also feed the Analyzer AI." : "Notes stay on this quotation."}</p>
        )}
        <Button variant="primary" size="sm" icon={<Send size={13} />} onClick={submit} disabled={!text.trim() || busy} className="ml-auto">Add note</Button>
      </div>
      <ol className="space-y-2">
        {comments.map((c) => (
          <li key={c.id} className="rounded-xl border border-[var(--border-card)] p-3">
            <div className="mb-1 flex items-center gap-2 text-[11px]">
              <span className="font-semibold text-[var(--text-primary)]">{c.author || "Agent"}</span>
              {c.kind === "status" ? <Badge tone="info">Status</Badge> : <Badge tone="brand">Follow up</Badge>}
              <span className="ml-auto font-mono text-[var(--text-tertiary)]">{at(c.at)}</span>
            </div>
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-primary)]">{c.text}</p>
          </li>
        ))}
        {comments.length === 0 ? <li className="rounded-xl border border-dashed border-[var(--border-card)] p-4 text-center text-[11px] text-[var(--text-tertiary)]">No notes yet — add the first follow-up.</li> : null}
      </ol>
    </section>
  );
}
