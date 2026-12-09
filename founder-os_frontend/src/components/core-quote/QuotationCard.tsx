"use client";

// QuotationCard — one row of the Quotation landing list, styled like the CRM
// dispatch floor's OrderCard (number + status chips + value, client line,
// labelled facts, pills). Handles both an app quotation and a Zoho-sent
// estimate (read-only, opened in its estimate thread).
import React from "react";
import { Lock } from "lucide-react";
import { inrWhole as inr } from "@/lib/format";
import { quoteStatusLabel, type QuoteRow } from "@/core-quote/queue";
import { REGIONS } from "@/telecalling/regions";

const CHIP: Record<string, string> = {
  draft: "border-zinc-400/40 bg-zinc-500/10 text-zinc-600 dark:text-zinc-300",
  issued: "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400",
  sent: "border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  accepted: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  declined: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
  zoho: "border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400",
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

export default function QuotationCard({ row, onOpen }: { row: QuoteRow; onOpen: () => void }) {
  const app = row.kind === "app" ? row.quote : null;
  const est = row.kind === "zoho" ? row.estimate : null;
  const number = app ? app.quoteNo : est!.estimateNumber;
  const client = app ? app.clientName : est!.customerName;
  const chipKey = app ? app.status : "zoho";
  const chipLabel = app ? quoteStatusLabel(app) : "Sent · Zoho";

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
            title="Open the quotation"
          >
            {number}
          </button>
          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${CHIP[chipKey] ?? CHIP.draft}`}>{chipLabel}</span>
          {est ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-zinc-300/60 px-2 py-0.5 text-[10px] font-semibold text-zinc-500 dark:border-zinc-700">
              <Lock className="h-3 w-3" /> read-only
            </span>
          ) : null}
          {row.stale ? (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
              Follow-up due
            </span>
          ) : null}
          {app?.soNumber ? (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
              {app.soNumber}
            </span>
          ) : null}
        </div>
        <div className="text-right">
          <div className="text-sm font-semibold tabular-nums">{inr(row.value)}</div>
          <div className="text-[10px] text-zinc-500">{app ? "incl. GST" : "Zoho total"}</div>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpen}
        className="mt-1.5 block w-full cursor-pointer truncate border-0 bg-transparent p-0 text-left text-sm font-medium text-zinc-800 underline-offset-2 hover:text-indigo-600 hover:underline dark:text-zinc-100 dark:hover:text-indigo-400"
        title="Open the quotation"
      >
        {client || "—"}
      </button>

      <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-zinc-100 pt-2.5 sm:grid-cols-4 dark:border-zinc-800">
        <Fact label={app ? "Quote date" : "Estimate date"} value={dayLabel(app ? app.issuedAt || app.createdAt : est!.date)} />
        <Fact label="Contact" value={(app ? app.contactName : est!.contactName) || "—"} />
        <Fact label="Prepared by" value={(app ? app.createdBy : est!.leadOf || est!.classification?.salesAgent) || "—"} />
        <Fact label="Region" value={regionLabel(row.region)} />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[10px]">
        <Pill tone={row.stale ? "amber" : "zinc"} label={ago(row.at)} />
        {app?.zohoEstimateId ? <Pill tone="violet" label="linked to Zoho" /> : null}
        {app?.status === "declined" && app.declinedAt ? <Pill tone="zinc" label={`declined ${dayLabel(app.declinedAt)}`} /> : null}
        {app?.status === "accepted" && app.acceptedAt ? <Pill tone="emerald" label={`accepted ${dayLabel(app.acceptedAt)}`} /> : null}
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

function Pill({ tone, label }: { tone: "amber" | "emerald" | "violet" | "zinc"; label: string }) {
  const tones = {
    amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    violet: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
    zinc: "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400",
  } as const;
  return <span className={`rounded-full px-2 py-0.5 font-semibold ${tones[tone]}`}>{label}</span>;
}
