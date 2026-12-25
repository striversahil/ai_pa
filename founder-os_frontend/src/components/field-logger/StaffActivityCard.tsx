"use client";

// StaffActivityCard — one field staffer's Field Logger activity.
//
// Collapsed: current detected district/area + paired status + contribution counts (visits filed,
// expense total). Expanded: the shared DraftInbox (staffId-filtered — the one
// review surface) plus the staffer's expense queue. Counts come from limit-1
// reads; full lists only mount on expand.
import { useState } from "react";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import { inr, relAgo } from "@/lib/format";
import DraftInbox from "@/components/field-reporting/DraftInbox";
import { fetchDraftList } from "@/field-reporting/api";
import { fetchConsoleExpenses, type FieldExpense } from "@/field-logger/api";
import type { FieldStaffLocation } from "@/field-logger/types";

function locationLabel(location: FieldStaffLocation | null): string {
  if (!location || typeof location.lat !== "number" || typeof location.lon !== "number") return "Location not shared yet";
  const place = [location.district || location.city, location.area, location.state].filter(Boolean).join(" · ");
  const when = relAgo(location.updatedAt || location.capturedAt);
  return `Currently in ${place || "unknown district"}${when ? ` · ${when}` : ""}`;
}

function ExpenseList({ staffId }: { staffId: string }) {
  const q = useSharedLiveQuery(`field:expenses:${staffId}:1`, () => fetchConsoleExpenses({ staffId, page: 1 }), {
    events: ["human-resources", "telecalling"], pollMs: 60000, staleMs: 30_000,
  });
  if (q.loading && !q.data) {
    return <p className="py-2 text-center text-[11px] text-zinc-500">Loading expenses…</p>;
  }
  if (q.error && !q.data) return null; // no review access — visits above stay visible
  const rows: FieldExpense[] = q.data?.rows ?? [];
  if (rows.length === 0) return <p className="py-2 text-center text-[11px] text-zinc-500">No expenses filed yet.</p>;
  return (
    <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
      {rows.slice(0, 10).map((e) => (
        <li key={e.id} className="flex items-baseline justify-between gap-2 py-1.5 text-[11px]">
          <span className="min-w-0 truncate text-zinc-600 dark:text-zinc-300">
            {e.day} · {e.city} · {e.dealerName}
          </span>
          <span className="shrink-0 font-bold">{inr(e.total)}</span>
          <span className="shrink-0 uppercase text-zinc-500">{e.status}</span>
        </li>
      ))}
    </ul>
  );
}

export default function StaffActivityCard({ staffId, name, location, pairedLabel }: {
  staffId: string; name: string; location: FieldStaffLocation | null; pairedLabel: string | null;
}) {
  const [open, setOpen] = useState(false);
  const visits = useSharedLiveQuery(`field:draft:${staffId}:pending:1`, () => fetchDraftList({ staffId, status: "pending", limit: 1 }), {
    events: ["field-staff", "master-data"], pollMs: 60000, staleMs: 30_000,
  });
  const expenses = useSharedLiveQuery(`field:expenses:${staffId}:1`, () => fetchConsoleExpenses({ staffId, page: 1 }), {
    events: ["human-resources", "telecalling"], pollMs: 60000, staleMs: 30_000,
  });
  const pending = visits.data?.total ?? 0;
  const expenseTotal = (expenses.data?.rows ?? []).reduce((s, e) => s + Number(e.total || 0), 0);

  return (
    <li className="rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center gap-2 border-0 bg-transparent px-3 py-2.5 text-left"
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${pairedLabel ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-700"}`} />
        <span className="min-w-0 flex-1">
          <b className="block truncate text-sm text-zinc-900 dark:text-zinc-100">{name}</b>
          <span className="block truncate text-[11px] text-zinc-500">
            {[locationLabel(location), pairedLabel ? `Paired · ${pairedLabel}` : "No phone"].join(" · ")}
          </span>
        </span>
        <span className="shrink-0 rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
          {pending} waiting
        </span>
        <span className="shrink-0 rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
          {inr(expenseTotal)}
        </span>
        <span className="shrink-0 text-[11px] font-bold text-zinc-400">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-zinc-200 px-3 py-2 dark:border-zinc-800">
          <DraftInbox title={`Reports — ${name}`} staffId={staffId} />
          <section className="rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
            <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">Expenses</h3>
            <ExpenseList staffId={staffId} />
          </section>
        </div>
      )}
    </li>
  );
}
