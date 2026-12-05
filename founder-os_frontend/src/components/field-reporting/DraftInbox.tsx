"use client";

// DraftInbox — the shared pending-field-report queue. Mounted above the Field
// Visit book and inside Sales Controller; the dialog is the ONLY review/edit
// surface, so both desks behave identically.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { PageJumper } from "@/components/ui/Pager";
import { fetchDraftList } from "@/field-reporting/api";
import type { FieldReportDraft } from "@/field-reporting/types";
import DraftDialog from "./DraftDialog";

const STATUS_TABS = [
  { key: "pending", label: "Pending" },
  { key: "needs_review", label: "Needs review" },
  { key: "confirmed", label: "Confirmed" },
  { key: "discarded", label: "Discarded" },
  { key: "all", label: "All" },
] as const;

function matchTone(draft: FieldReportDraft): string {
  if (draft.status === "confirmed") return "bg-emerald-500/10 text-emerald-600 ring-emerald-500/30 dark:text-emerald-400";
  if (draft.match.kind === "ambiguous") return "bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-400";
  if (draft.match.masterId) return "bg-indigo-500/10 text-indigo-600 ring-indigo-500/30 dark:text-indigo-400";
  return "bg-zinc-500/10 text-zinc-600 ring-zinc-500/20 dark:text-zinc-300";
}

function matchText(draft: FieldReportDraft): string {
  if (draft.match.masterName) return draft.match.masterName;
  if (draft.match.kind === "ambiguous") return "Choose a match";
  return "New customer";
}

export default function DraftInbox({
  staffId, sourceId, title = "Field reports", defaultStatus = "pending", onCount,
}: {
  staffId?: string; sourceId?: string; title?: string;
  defaultStatus?: string; onCount?: (pending: number) => void;
}) {
  const [status, setStatus] = useState(defaultStatus);
  const [q, setQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const query = useLiveDashboard(
    useCallback(() => fetchDraftList({
      status, staffId, sourceId, q: appliedQ, page, limit: 50,
    }), [status, staffId, sourceId, appliedQ, page]),
    { events: ["field-staff", "master-data"], deps: [status, staffId, sourceId, appliedQ, page], pollMs: 60_000 },
  );
  const data = query.data;
  const drafts = useMemo(() => data?.drafts ?? [], [data]);
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  useEffect(() => {
    if (data && onCount && status === "pending") onCount(data.total);
  }, [data, onCount, status]);

  const chooseStatus = (next: string) => { setStatus(next); setPage(1); };
  return (
    <section className="space-y-2 rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0">
          <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">{title}</h3>
          <p className="text-[10px] text-[var(--text-tertiary)]">Form submissions wait here until someone confirms the customer update.</p>
        </div>
        <span className="flex-1" />
        {data ? <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">{data.total} {status === "pending" ? "waiting" : "shown"}</span> : null}
        <button type="button" onClick={() => query.refresh()} className="text-[10px] font-bold text-[var(--text-tertiary)] underline">Refresh</button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {STATUS_TABS.map((tab) => (
          <button key={tab.key} type="button" onClick={() => chooseStatus(tab.key)}
            className={`rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 transition ${status === tab.key ? "bg-brand-indigo text-white ring-brand-indigo" : "bg-[var(--bg-card)] text-[var(--text-secondary)] ring-[var(--border-card)]"}`}>
            {tab.label}
          </button>
        ))}
        <form className="ml-auto flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); setPage(1); setAppliedQ(q.trim()); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mill, region or source"
            className="w-40 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[10px] text-[var(--text-primary)] outline-none" />
          <button type="submit" className="rounded-lg border border-[var(--border-card)] px-2 py-1 text-[10px] font-bold text-[var(--text-secondary)]">Search</button>
        </form>
      </div>

      {query.loading && !data ? <p className="animate-pulse py-3 text-center text-[11px] text-[var(--text-tertiary)]">Loading drafts…</p> : null}
      {query.error ? <p className="py-2 text-[11px] text-rose-600">Drafts failed to load: {String((query.error as any)?.message ?? query.error)}</p> : null}
      {!query.loading && drafts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border-card)] p-3 text-center text-[11px] text-[var(--text-tertiary)]">
          No field reports in this view.
        </p>
      ) : null}

      <div className="divide-y divide-[var(--border-card)]">
        {drafts.map((draft) => {
          const mill = draft.mapped.millName || draft.extra.find((e) => /mill/i.test(e.label))?.value || "Untitled submission";
          return (
            <button key={draft.id} type="button" onClick={() => setSelectedId(draft.id)}
              className="flex w-full items-center gap-2 py-2 text-left transition hover:bg-[var(--bg-input)]/60">
              <span className={`h-2 w-2 flex-shrink-0 rounded-full ${draft.status === "needs_review" ? "bg-amber-500" : draft.status === "confirmed" ? "bg-emerald-500" : draft.status === "discarded" ? "bg-zinc-400" : "bg-indigo-500"}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-[var(--text-primary)]">{mill}</span>
                <span className="block truncate text-[10px] text-[var(--text-tertiary)]">
                  {[draft.day, draft.region, draft.staffName, draft.sourceLabel].filter(Boolean).join(" · ")}
                  {draft.reviewReasons.length ? ` · ${draft.reviewReasons.join(" · ")}` : ""}
                </span>
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 ${matchTone(draft)}`}>{matchText(draft)}</span>
            </button>
          );
        })}
      </div>

      {data && data.total > data.limit ? (
        <div className="flex justify-end">
          <PageJumper page={data.page} totalPages={totalPages} onJump={setPage} />
        </div>
      ) : null}

      {selectedId ? (
        <DraftDialog
          draftId={selectedId}
          onClose={() => setSelectedId(null)}
          onChanged={() => { query.refresh(); }}
        />
      ) : null}
    </section>
  );
}
