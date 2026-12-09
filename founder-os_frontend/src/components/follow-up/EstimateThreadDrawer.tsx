"use client";

// EstimateThreadDrawer — one sent estimate: details, the Analyzer's AI read,
// a note composer and the COMPLETE comment history (newest first; historical
// Zoho comments + in-app follow-up notes in one thread).
import React, { useState } from "react";
import { Send } from "lucide-react";
import { Badge, Button, Drawer } from "@/components/ui";
import { inr } from "@/lib/format";
import { MAX_COMMENT_CHARS, sortedThread } from "@/follow-up/board";
import type { Estimate } from "@/components/zoho/types";
import ZohoQuoteLines from "@/components/core-quote/ZohoQuoteLines";

function Field({ label, value }: { label: string; value?: React.ReactNode }) {
  if (value === undefined || value === null || value === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</dt>
      <dd className="truncate text-xs text-[var(--text-primary)]">{value}</dd>
    </div>
  );
}

function AiRead({ e }: { e: Estimate }) {
  const c = e.classification;
  if (!c) return <p className="text-[11px] text-[var(--text-tertiary)]">Not analysed yet — the Analyzer reads new notes on its next run (every 15 min in office hours).</p>;
  const yes = (v: unknown) => String(v) === "Yes" || v === true;
  return (
    <div className="space-y-2">
      {c.summary ? <p className="text-xs leading-relaxed text-[var(--text-primary)]">{String(c.summary)}</p> : null}
      <div className="flex flex-wrap gap-1.5">
        {c.meaningfulUpdate ? <Badge tone="success">Meaningful update</Badge> : <Badge tone="neutral">No meaningful update</Badge>}
        {yes(c.underDiscussion) ? <Badge tone="info">Under discussion</Badge> : null}
        {yes(c.notAnswering) ? <Badge tone="danger">Not answering</Badge> : null}
        {yes(c.confirm) ? <Badge tone="success">Confirm</Badge> : null}
        {yes(c.movingSlow) ? <Badge tone="warning">Moving slow</Badge> : null}
        {typeof c.intentScore === "number" ? <Badge tone="brand">Effort {c.intentScore}/10</Badge> : null}
      </div>
    </div>
  );
}

export default function EstimateThreadDrawer({
  estimate: e, onClose, onAdd, width = "max-w-xl",
}: { estimate: Estimate; onClose: () => void; onAdd: (text: string) => Promise<unknown>; width?: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const thread = sortedThread(e);

  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    setErr("");
    setText("");
    try {
      await onAdd(t);
    } catch (x: any) {
      setText(t);
      setErr(x?.message || "Could not save the note");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer title={e.customerName} subtitle={`${e.estimateNumber} · ${inr(Number(e.total) || 0)}`} onClose={onClose} width={width}>
      <div className="space-y-4 p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-[var(--border-card)] p-3 sm:grid-cols-4">
          <Field label="Region" value={String((e as any).region || "Unmapped")} />
          <Field label="Estimate date" value={e.date} />
          <Field label="Lead of" value={e.leadOf} />
          <Field label="Contact" value={e.contactName} />
          <Field label="Phone" value={e.contactPhone ? <a href={`tel:${e.contactPhone}`} className="text-brand-indigo">{e.contactPhone}</a> : undefined} />
          <Field label="Location" value={e.location} />
          <Field label="Enquiry" value={e.enquiryNumber} />
          <Field label="Source" value={e.sourceLead} />
        </dl>

        {/* Wide sheet (same shape as QuotationDrawer / Customer Master): the
            document and the Analyzer read take the main column, the follow-up
            composer + complete history sit beside it. */}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
            <ZohoQuoteLines estimateId={e.estimateId} />

            <section className="rounded-xl border border-[var(--border-card)] p-3">
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Analyzer read</h4>
              <AiRead e={e} />
            </section>
          </div>

          <aside className="min-w-0 space-y-4">
            <section className="space-y-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Follow-up note</h4>
              <textarea
                value={text}
                onChange={(ev) => setText(ev.target.value.slice(0, MAX_COMMENT_CHARS))}
                onKeyDown={(ev) => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); submit(); } }}
                rows={3}
                placeholder="What happened on this follow-up? Customer response, next step, date… (Enter to save, Shift+Enter for a new line)"
                className="w-full resize-y rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] p-3 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo"
              />
              <div className="flex items-center gap-2">
                {err ? <p className="text-[11px] text-[var(--color-danger)]">{err}</p> : <p className="text-[11px] text-[var(--text-tertiary)]">Saved notes feed the Analyzer AI automatically.</p>}
                <Button variant="primary" size="sm" icon={<Send size={13} />} onClick={submit} disabled={!text.trim() || busy} className="ml-auto">
                  Add note
                </Button>
              </div>
            </section>

            <section>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">History ({thread.length})</h4>
              {thread.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border-card)] p-4 text-center text-[11px] text-[var(--text-tertiary)]">No comments yet — add the first follow-up note.</p>
              ) : (
                <ol className="space-y-2">
                  {thread.map((c) => (
                    <li key={c.commentId} className={`rounded-xl border border-[var(--border-card)] p-3 ${String(c.commentId).startsWith("tmp-") ? "opacity-60" : ""}`}>
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-[var(--text-primary)]">{c.commentedBy || "Agent"}</span>
                        {c.dateDescription === "follow-up" ? <Badge tone="brand">Follow up</Badge> : <Badge tone="neutral">Zoho</Badge>}
                        <span className="ml-auto font-mono text-[var(--text-tertiary)]">{c.dateFormatted || c.date}</span>
                      </div>
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-primary)]">{c.description}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </aside>
        </div>
      </div>
    </Drawer>
  );
}
