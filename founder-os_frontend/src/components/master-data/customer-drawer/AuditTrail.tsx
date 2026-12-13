"use client";

// AuditTrail — every change to this client, newest first (core_log rows with
// domain 'master-data'). Same reading order as the CRM order panel's trail:
// what happened, who did it, when, then field-level old → new lines.
import { useState } from "react";
import { ChevronDown, ScrollText } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { eventLabel, fetchCustomerLog, fieldLabel, rowDiffs, type LogRow } from "@/customer-records/log";
import { fmtDayYear } from "@/lib/format";
import SectionCard from "./SectionCard";

const COLLAPSED = 6;

function timeOf(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

function Entry({ row }: { row: LogRow }) {
  const diffs = rowDiffs(row);
  const extra = row.changes as Record<string, unknown>;
  const requestedBy = typeof extra.requestedByName === "string" ? extra.requestedByName : "";
  // Non-client domains (a call, a field visit) ride the same trail: the number /
  // mill name is the refLabel, the duration rides qty (call rows).
  const detail = row.domain === "call" && row.qty ? `${row.refLabel} · ${row.qty}s` : row.refLabel;
  return (
    <li className="rounded-xl border border-zinc-200/80 px-3 py-2 dark:border-zinc-800">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-[12px] font-semibold text-zinc-900 dark:text-zinc-100">{eventLabel(row)}</span>
        <span className="text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
          {row.createdAt ? `${fmtDayYear(row.createdAt)} · ${timeOf(row.createdAt)}` : row.day}
        </span>
      </div>
      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
        {row.actorName || "System"}
        {requestedBy ? ` · requested by ${requestedBy}` : ""}
        {detail ? ` · ${detail}` : ""}
      </p>
      {diffs.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {diffs.map((d) => (
            <li key={d.key} className="text-[11px] leading-snug text-zinc-700 dark:text-zinc-300">
              <span className="font-medium">{fieldLabel(d.key)}:</span>{" "}
              <span className="text-zinc-500 line-through decoration-zinc-300 dark:text-zinc-400">{d.before}</span>
              {d.after !== null ? <> → <span>{d.after}</span></> : null}
            </li>
          ))}
        </ul>
      )}
      {row.note ? <p className="mt-1 whitespace-pre-line text-[11px] italic text-zinc-500 dark:text-zinc-400">{row.note}</p> : null}
    </li>
  );
}

export default function AuditTrail({ customerId }: { customerId: string }) {
  const q = useLiveQuery(() => fetchCustomerLog(customerId), { events: ["master-data", "device-calls"], deps: [customerId] });
  const [all, setAll] = useState(false);
  const rows = q.data ?? [];
  const shown = all ? rows : rows.slice(0, COLLAPSED);
  return (
    <SectionCard icon={ScrollText} tone="zinc" title="Audit trail" hint="Every interaction with this client — edits, calls, field visits — who, when, old → new">
      {q.loading && rows.length === 0 ? (
        <div className="h-16 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800/60" />
      ) : q.error && rows.length === 0 ? (
        <p className="text-[12px] text-rose-600 dark:text-rose-400">{(q.error as any)?.message || "Could not load the audit trail"}</p>
      ) : rows.length === 0 ? (
        <p className="text-[12px] text-zinc-500 dark:text-zinc-400">No changes recorded yet.</p>
      ) : (
        <>
          <ul className="space-y-1.5">{shown.map((r) => <Entry key={r.id} row={r} />)}</ul>
          {rows.length > COLLAPSED && (
            <button type="button" onClick={() => setAll((v) => !v)}
              className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
              <ChevronDown className={`h-3 w-3 transition-transform ${all ? "rotate-180" : ""}`} />
              {all ? "Show fewer" : `Show all ${rows.length}`}
            </button>
          )}
        </>
      )}
    </SectionCard>
  );
}
