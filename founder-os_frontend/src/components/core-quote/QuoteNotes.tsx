"use client";

// QuoteNotes — daily follow-up notes on a quotation (newest first) + the
// status lines (issued / sent / accepted …). Same composer feel as Follow up:
// Enter saves, Shift+Enter breaks the line.
import React, { useState } from "react";
import { Clock, Send } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { istDate } from "@/core-quote/document";
import { defaultFollowUpInput, followUpTimeLabel, localInputToIso } from "@/core-quote/followup";
import type { QuoteComment } from "@/core-quote/types";

const MAX = 2000; // mirror: backend modules/core-quote/pure.ts#MAX_NOTE_CHARS

function at(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const time = new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return `${istDate(iso)} ${time}`;
}

export default function QuoteNotes({
  comments, onAdd, requireNextFollowUp = false, autoFocus = false,
}: {
  comments: QuoteComment[];
  onAdd: (text: string, nextFollowUpAt: string) => Promise<unknown>;
  requireNextFollowUp?: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  const [nextAt, setNextAt] = useState(() => (requireNextFollowUp ? defaultFollowUpInput() : ""));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    const iso = localInputToIso(nextAt);
    if (requireNextFollowUp) {
      if (!iso) { setErr("Next follow-up date and time is required"); return; }
      if (Date.parse(iso) <= Date.now()) { setErr("Next follow-up must be in the future"); return; }
    }
    setBusy(true); setErr(""); setText(""); setNextAt(requireNextFollowUp ? defaultFollowUpInput() : "");
    try { await onAdd(t, iso); } catch (x: any) { setText(t); setNextAt(nextAt); setErr(x?.message || "Could not save the note"); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-2">
      <textarea
        autoFocus={autoFocus}
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, MAX))}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }}
        rows={3}
        placeholder="Today's follow-up: client response, next step, date… (Enter to save)"
        className="w-full resize-y rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-3 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo"
      />
      <label className="block">
        <span className="text-[9px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
          Next follow-up {requireNextFollowUp ? <span className="text-rose-500">*</span> : "(optional)"}
        </span>
        <input
          type="datetime-local"
          value={nextAt}
          onChange={(e) => setNextAt(e.target.value)}
          aria-label="Next follow-up date and time"
          className="mt-0.5 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo"
        />
      </label>
      <div className="flex items-center gap-2">
        {err ? <p className="text-[11px] text-[var(--color-danger)]">{err}</p> : (
          <p className="text-[11px] text-[var(--text-tertiary)]">Notes stay on this quote.</p>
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
            {c.nextFollowUpAt ? (
              <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                <Clock className="h-3 w-3" /> Next follow-up · {followUpTimeLabel(c.nextFollowUpAt)}
              </span>
            ) : null}
          </li>
        ))}
        {comments.length === 0 ? <li className="rounded-xl border border-dashed border-[var(--border-card)] p-4 text-center text-[11px] text-[var(--text-tertiary)]">No notes yet — add the first follow-up.</li> : null}
      </ol>
    </section>
  );
}
