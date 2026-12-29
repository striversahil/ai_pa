"use client";

// QuotationCard — one row of the Quotes landing list, styled like the CRM
// dispatch floor's OrderCard (number + status chips + value, client line,
// labelled facts, pills). Every row is a local quote.
import React from "react";
import { inrWhole as inr } from "@/lib/format";
import { quoteStatusLabel, type QuoteRow } from "@/core-quote/queue";
import { LIFECYCLE_META, type Lifecycle } from "@/crm/types";
import { REGIONS } from "@/telecalling/regions";
import SegmentChip from "@/components/SegmentChip";
import { analysisChips, CHIP_TONE, quoteVerdict, VERDICT_TONE } from "@/core-quote/analysis";
import { relativeTime } from "@/master-data/normalize";

const CHIP: Record<string, string> = {
  draft: "border-zinc-400/40 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
  issued: "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400",
  sent: "border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  accepted: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  declined: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
};

const dayLabel = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const dt = new Date(String(iso).length <= 10 ? `${iso}T00:00:00` : String(iso));
  if (isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};
const ago = (ms: number) => {
  if (!ms) return "no note yet";
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  return d <= 0 ? "noted today" : `last note ${d}d ago`;
};
const regionLabel = (r: string) => (REGIONS.find((x) => x.id === r) ? r : "Unmapped");

export default function QuotationCard({ row, onOpen }: {
  row: QuoteRow;
  onOpen: () => void;
}) {
  const q = row.quote;

  return (
    <div
      className={`group rounded-2xl border bg-white p-3.5 shadow-sm transition-shadow hover:shadow-md dark:bg-zinc-900/60 ${
        row.stale ? "border-amber-300 dark:border-amber-500/40" : "border-zinc-200 dark:border-zinc-800"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpen}
            className="cursor-pointer border-0 bg-transparent p-0 font-mono text-sm font-semibold tracking-tight text-zinc-900 underline-offset-2 hover:text-indigo-600 hover:underline dark:text-zinc-100 dark:hover:text-indigo-400"
            title="Open the quote"
          >
            {q.quoteNo}
          </button>
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${CHIP[q.status] ?? CHIP.draft}`}>{quoteStatusLabel(q)}</span>
          <SegmentChip segment={q.segment} />
          {row.stale ? (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
              Follow-up due
            </span>
          ) : null}
          {q.soNumber ? (
            <>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                {q.soNumber}
              </span>
              {q.soLifecycle ? (
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${LIFECYCLE_META[q.soLifecycle as Lifecycle]?.chip ?? ""}`}>
                  {LIFECYCLE_META[q.soLifecycle as Lifecycle]?.label ?? q.soLifecycle}
                </span>
              ) : null}
            </>
          ) : null}
        </div>
        <div className="text-right">
          <div className="text-sm font-semibold tabular-nums">{inr(row.value)}</div>
          <div className="text-[10px] text-zinc-500">incl. GST</div>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpen}
        className="mt-1.5 block min-h-10 w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-sm font-medium text-zinc-800 underline-offset-2 hover:text-indigo-600 hover:underline dark:text-zinc-100 dark:hover:text-indigo-400"
        title="Open the quote"
      >
        {q.clientName || "—"}
      </button>

      <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-zinc-100 pt-2.5 sm:grid-cols-4 dark:border-zinc-800">
        <Fact label="Quote date" value={dayLabel(q.issuedAt || q.createdAt)} />
        <Fact label="Contact" value={q.contactName || "—"} />
        <Fact label="Prepared by" value={q.createdBy || "—"} />
        <Fact label="Region" value={regionLabel(row.region)} />
        {row.sourceEstimateNumber ? <Fact label="Estimate" value={row.sourceEstimateNumber} /> : null}
      </div>

      {q.status === "sent" && q.analysis ? (
        <div className="mt-2.5 rounded-xl border border-zinc-100 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/30">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${VERDICT_TONE[quoteVerdict(q.analysis).tone]}`}
              title={quoteVerdict(q.analysis).detail}
            >
              {quoteVerdict(q.analysis).label}
            </span>
            {analysisChips(q.analysis).map((chip) => (
              <span key={chip.label} className={`rounded-full border px-2 py-0.5 text-[9px] font-semibold ${CHIP_TONE[chip.tone]}`}>
                {chip.label}
              </span>
            ))}
          </div>
          {q.analysis.note ? (
            <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-zinc-600 dark:text-zinc-300" title={q.analysis.note.text}>
              “{q.analysis.note.text}”
            </p>
          ) : (
            <p className="mt-1.5 text-[11px] italic text-zinc-400">No follow-up note recorded yet.</p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[9px] text-zinc-400">
            {q.analysis.note ? <span>{q.analysis.note.author || "Agent"} · {relativeTime(q.analysis.note.at)}</span> : null}
            {q.analysis.state === "pending" ? <span className="font-semibold text-sky-500">Analysing…</span> : null}
            {q.analysis.state === "failed" ? <span className="font-semibold text-amber-500">Retrying analysis</span> : null}
            {q.analysis.state === "ready" && q.analysis.reasoning ? (
              <span className="min-w-0 truncate" title={q.analysis.reasoning}>Why: {q.analysis.reasoning}</span>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[10px]">
        <Pill tone={row.stale ? "amber" : "zinc"} label={ago(row.at)} />
        {q.status === "declined" && q.declinedAt ? <Pill tone="zinc" label={`declined ${dayLabel(q.declinedAt)}`} /> : null}
        {q.status === "accepted" && q.acceptedAt ? <Pill tone="emerald" label={`accepted ${dayLabel(q.acceptedAt)}`} /> : null}
      </div>
    </div>
  );
}

export const MemoQuotationCard = React.memo(QuotationCard);

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">{label}</div>
      <div className="mt-0.5 truncate text-[11px] font-medium text-zinc-700 dark:text-zinc-200" title={value}>{value}</div>
    </div>
  );
}

function Pill({ tone, label }: { tone: "amber" | "emerald" | "zinc"; label: string }) {
  const tones = {
    amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    zinc: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400",
  } as const;
  return <span className={`rounded-full px-2 py-0.5 font-semibold ${tones[tone]}`}>{label}</span>;
}
