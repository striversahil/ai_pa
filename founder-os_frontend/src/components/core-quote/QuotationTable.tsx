"use client";

// QuotationTable — the permanent compact Quotes list. Sent rows carry the
// analyzer quality, follow-up schedule and direct Call/Comments/Update/More
// actions; Accepted/Declined/Draft rows are read-only status rows (no AI, no
// status actions). Inline Update expands inside the row so context is kept.
import React, { useState } from "react";
import { AlertTriangle, ArrowRight, Check, Clock, MessageSquare, MoreHorizontal, Pencil, Phone } from "lucide-react";
import Popover from "@/components/ui/Popover";
import { inrWhole } from "@/lib/format";
import { relativeTime } from "@/master-data/normalize";
import { copyText } from "@/integrations/gateway-copy";
import { quoteStatusLabel, type QuoteRow } from "@/core-quote/queue";
import { quoteVerdict, VERDICT_TONE } from "@/core-quote/analysis";
import {
  computeFollowUpState, defaultFollowUpInput, FOLLOWUP_META, FOLLOWUP_TONE, followUpPresetInput,
  followUpTimeLabel, localInputToIso,
} from "@/core-quote/followup";
import type { RowNotice } from "@/core-quote/useQuoteRowActions";
import type { CoreQuote } from "@/core-quote/types";
import SegmentChip from "@/components/SegmentChip";
import { LIFECYCLE_META, type Lifecycle } from "@/crm/types";

const CHIP: Record<string, string> = {
  draft: "border-zinc-400/40 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
  issued: "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400",
  sent: "border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  accepted: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  declined: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
};
const BTN = "inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[10px] font-semibold text-zinc-700 shadow-sm hover:border-indigo-300 hover:text-indigo-600 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200";

function followUpOf(q: CoreQuote) {
  const state = q.followUpState ?? computeFollowUpState({
    nextFollowUpAt: q.nextFollowUpAt ?? q.latestNote?.nextFollowUpAt ?? "",
    latestNoteAt: q.latestNote?.at ?? "",
    hasNote: !!q.latestNote?.id,
  });
  return FOLLOWUP_META[state] ?? FOLLOWUP_META.unscheduled;
}

function InlineFollowUp({ quote, onSave, onCancel }: {
  quote: CoreQuote;
  onSave: (text: string, nextIso: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const [nextAt, setNextAt] = useState(() => defaultFollowUpInput());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    const t = text.trim();
    const iso = localInputToIso(nextAt);
    if (!t) { setErr("Write a follow-up comment"); return; }
    if (!iso) { setErr("Next follow-up date and time is required"); return; }
    if (Date.parse(iso) <= Date.now()) { setErr("Next follow-up must be in the future"); return; }
    setBusy(true); setErr("");
    try {
      await onSave(t, iso);
      onCancel();
    } catch (e: any) {
      setErr(e?.message || "Could not save the follow-up");
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 dark:border-indigo-500/30 dark:bg-indigo-950/25">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[11px] font-bold text-zinc-800 dark:text-zinc-100">Update follow-up · {quote.clientName}</h4>
        <span className="font-mono text-[10px] text-zinc-500">{quote.quoteNo}</span>
      </div>
      <textarea
        autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={2000}
        placeholder="Call outcome, customer response, next step…"
        aria-label="New follow-up comment"
        className="w-full resize-y rounded-lg border border-zinc-200 bg-white p-2 text-xs text-zinc-800 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
      />
      <div className="flex flex-wrap items-end gap-2">
        <label className="block min-w-[190px]">
          <span className="text-[9px] font-bold uppercase tracking-wide text-zinc-500">Next follow-up date &amp; time <span className="text-rose-500">*</span></span>
          <input
            type="datetime-local" value={nextAt} onChange={(e) => setNextAt(e.target.value)}
            aria-label="Next follow-up date and time"
            className="mt-0.5 w-full rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-800 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {[
            { label: "Tomorrow", days: 1 },
            { label: "In 2 days", days: 2 },
            { label: "In 3 days", days: 3 },
            { label: "Next week", days: 7 },
          ].map((p) => (
            <button key={p.days} type="button" onClick={() => setNextAt(followUpPresetInput(p.days))}
              className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[10px] font-semibold text-zinc-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {err ? <p className="text-[11px] font-semibold text-rose-600">{err}</p> : null}
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={BTN}>Cancel</button>
          <button type="button" onClick={() => void save()} disabled={busy}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-500 disabled:opacity-50">
            {busy ? "Saving…" : "Save follow-up"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Quality({ quote }: { quote: CoreQuote }) {
  const v = quoteVerdict(quote.analysis);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${VERDICT_TONE[v.tone]}`} title={v.detail}>
      {v.tone === "emerald" ? <Check className="h-3 w-3" /> : v.tone === "sky" || v.tone === "amber" ? <Clock className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
      {v.label}
    </span>
  );
}

function Row({
  row, sent, queueMode, expanded, onExpand, onOpen, onCall, onSaveFollowup, onEscalate, callBusy,
}: {
  row: QuoteRow;
  sent: boolean;
  queueMode?: boolean;
  expanded: boolean;
  onExpand: () => void;
  onOpen: (focusNotes?: boolean) => void;
  onCall: () => void;
  onSaveFollowup: (text: string, nextIso: string) => Promise<void>;
  onEscalate: () => void;
  callBusy: boolean;
}) {
  const q = row.quote;
  const [moreOpen, setMoreOpen] = useState(false);
  const note = q.latestNote ?? null;
  const when = note?.at || q.lastNoteAt || q.acceptedAt || q.declinedAt || q.updatedAt || q.createdAt;
  const f = followUpOf(q);
  const lastText = note?.text || (sent ? "No follow-up comment yet." : `${quoteStatusLabel(q)} ${relativeTime(when)}`);
  const delegation = q.delegation ?? null;
  return (
    <>
      <tr
        onClick={() => onOpen(false)}
        className={`cursor-pointer border-b border-zinc-100 transition-colors hover:bg-zinc-50/80 dark:border-zinc-800 dark:hover:bg-zinc-800/30 ${expanded ? "bg-indigo-50/40 dark:bg-indigo-950/20" : ""}`}
      >
        <td className="px-3 py-2.5 align-top">
          <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(false); }}
            className="block max-w-[280px] truncate border-0 bg-transparent p-0 text-left text-[13px] font-bold text-zinc-900 hover:text-indigo-600 hover:underline dark:text-zinc-100 dark:hover:text-indigo-400">
            {q.clientName || "—"}
          </button>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-500">
            <span className="font-mono">{q.quoteNo}</span>
            {row.region ? <span>· {row.region}</span> : null}
            <SegmentChip segment={q.segment} />
            {delegation ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[9px] font-bold text-indigo-600 dark:text-indigo-300">
                <ArrowRight className="h-2.5 w-2.5" /> Escalated to {delegation.delegateName}
              </span>
            ) : null}
            {q.soNumber ? (
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                {q.soNumber}{q.soLifecycle ? ` · ${LIFECYCLE_META[q.soLifecycle as Lifecycle]?.label ?? q.soLifecycle}` : ""}
              </span>
            ) : null}
          </div>
        </td>
        <td className="px-3 py-2.5 align-top text-right font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{inrWhole(row.value)}</td>
        <td className="max-w-[260px] px-3 py-2.5 align-top">
          {sent ? (
            queueMode && delegation ? (
              <>
                <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
                  By {delegation.delegatedByName || "Unknown"} · {relativeTime(delegation.delegatedAt)}
                </div>
                <div className="mt-0.5 line-clamp-2 text-[10px] text-zinc-500" title={delegation.remark}>{delegation.remark}</div>
              </>
            ) : (
              <>
                <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
                  {relativeTime(when) || "no update yet"} {note?.author ? <span className="font-normal text-zinc-400">· {note.author}</span> : null}
                </div>
                <div className="mt-0.5 line-clamp-1 text-[10px] text-zinc-500" title={lastText}>{lastText}</div>
              </>
            )
          ) : (
            <>
              <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">{relativeTime(when)}</div>
              <div className="mt-0.5 line-clamp-1 text-[10px] text-zinc-500">{lastText}</div>
            </>
          )}
        </td>
        {sent ? (
          <>
            <td className="px-3 py-2.5 align-top"><Quality quote={q} /></td>
            <td className="px-3 py-2.5 align-top">
              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${FOLLOWUP_TONE[f.tone]}`} title={f.hint}>
                <Clock className="h-3 w-3" /> {f.label}
              </span>
              {q.nextFollowUpAt ? <div className="mt-0.5 text-[9px] text-zinc-400">{followUpTimeLabel(q.nextFollowUpAt)}</div> : null}
            </td>
            <td className="px-3 py-2.5 align-top" onClick={(e) => e.stopPropagation()}>
              <div className="flex flex-wrap items-center justify-end gap-1">
                <button type="button" title="Call via Auto Dialer" aria-label={`Call ${q.clientName}`} disabled={callBusy}
                  onClick={onCall} className={BTN}><Phone className="h-3 w-3" /> Call</button>
                <button type="button" title="Open follow-up comments" aria-label={`Comments ${q.quoteNo}`}
                  onClick={() => onOpen(true)} className={BTN}><MessageSquare className="h-3 w-3" /></button>
                <button type="button" title="Update follow-up inline" aria-label={`Update follow-up ${q.quoteNo}`}
                  onClick={onExpand} className={BTN}><Pencil className="h-3 w-3" /> Update</button>
                {queueMode ? (
                  <button type="button" title="Re-delegate this quotation" onClick={onEscalate} className={BTN}>
                    <ArrowRight className="h-3 w-3" /> Re-delegate
                  </button>
                ) : null}
                <Popover open={moreOpen} onOpenChange={setMoreOpen} align="right" widthClass="w-44"
                  trigger={<button type="button" title="More actions" aria-label="More actions" className={BTN}><MoreHorizontal className="h-3 w-3" /></button>}>
                  <div className="p-1.5">
                    <button type="button" onClick={() => { setMoreOpen(false); onOpen(false); }} className="block w-full rounded-md px-2 py-1.5 text-left text-[11px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800">Open quote</button>
                    <button type="button" onClick={() => { setMoreOpen(false); onEscalate(); }} className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[11px] font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800">
                      <ArrowRight className="h-3 w-3" /> {delegation ? "Re-delegate" : "Escalate To"}
                    </button>
                    <button type="button" disabled={!q.contactPhone} onClick={() => { setMoreOpen(false); void copyText(q.contactPhone); }} className="block w-full rounded-md px-2 py-1.5 text-left text-[11px] font-semibold hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800">Copy phone</button>
                  </div>
                </Popover>
              </div>
            </td>
          </>
        ) : (
          <td className="px-3 py-2.5 align-top">
            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${CHIP[q.status] ?? CHIP.draft}`}>{quoteStatusLabel(q)}</span>
          </td>
        )}
      </tr>
      {sent && expanded ? (
        <tr className="border-b border-zinc-100 bg-zinc-50/60 dark:border-zinc-800 dark:bg-zinc-900/40">
          <td colSpan={6} className="px-3 py-2.5">
            <InlineFollowUp quote={q} onSave={onSaveFollowup} onCancel={onExpand} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

export default function QuotationTable({
  rows, sent, queueMode = false, onOpen, onCall, onSaveFollowup, onEscalate, callBusy, notice,
}: {
  rows: QuoteRow[];
  sent: boolean;
  queueMode?: boolean;
  onOpen: (quoteId: string, focusNotes?: boolean) => void;
  onCall: (quoteId: string) => void;
  onSaveFollowup: (quoteId: string, text: string, nextIso: string) => Promise<void>;
  onEscalate: (quoteId: string) => void;
  callBusy: string | null;
  notice?: RowNotice | null;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      {notice ? (
        <p className={`rounded-lg border px-3 py-2 text-[11px] font-semibold ${
          notice.tone === "ok"
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
            : "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
        }`}>{notice.text}</p>
      ) : null}
      <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900/50">
        <table className="w-full min-w-[860px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-zinc-200 bg-zinc-50/80 text-[10px] font-bold uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              <th className="px-3 py-2.5">Client / Quote</th>
              <th className="px-3 py-2.5 text-right">Amount</th>
              <th className="px-3 py-2.5">{queueMode ? "Delegated / reason" : "Last update"}</th>
              {sent ? (
                <>
                  <th className="px-3 py-2.5">Comment quality</th>
                  <th className="px-3 py-2.5">Follow-up</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </>
              ) : <th className="px-3 py-2.5">Status</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row
                key={row.key}
                row={row}
                sent={sent}
                queueMode={queueMode}
                expanded={expanded === row.quote.id}
                onExpand={() => setExpanded((v) => (v === row.quote.id ? null : row.quote.id))}
                onOpen={(focus) => onOpen(row.quote.id, focus)}
                onCall={() => onCall(row.quote.id)}
                onSaveFollowup={(text, nextIso) => onSaveFollowup(row.quote.id, text, nextIso)}
                onEscalate={() => onEscalate(row.quote.id)}
                callBusy={callBusy === row.quote.id}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
