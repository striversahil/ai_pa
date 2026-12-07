"use client";

// FollowUpBoard — Sales → Follow up (2026-12-07).
//
// Every `sent` estimate, split horizontally into region columns (R1–R4 +
// Unmapped), stalest follow-up first. Clicking a card opens the estimate's
// full comment history with a composer. Notes are saved in-app (Zoho comments
// are no longer synced) and feed the Analyzer's AI pass on its next tick.
import React, { useCallback, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useAuth } from "@/auth/AuthContext";
import { useLiveDashboard, useOptimisticMutation, patchRowInLists } from "@/hooks/useLiveData";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui";
import { inrShort } from "@/lib/format";
import { addFollowUpComment, fetchFollowUp } from "@/follow-up/api";
import { buildColumns, tempComment } from "@/follow-up/board";
import type { Estimate } from "@/components/zoho/types";
import FollowUpCard from "./FollowUpCard";
import EstimateThreadDrawer from "./EstimateThreadDrawer";

export default function FollowUpBoard() {
  const { me } = useAuth();
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const query = useLiveDashboard(useCallback(() => fetchFollowUp(), []), { events: ["estimates"] });
  const { mutate } = useOptimisticMutation(query);
  const estimates = useMemo(() => query.data?.estimates ?? [], [query.data]);
  const columns = useMemo(() => buildColumns(estimates, q), [estimates, q]);
  const open = useMemo(() => estimates.find((e) => e.estimateId === openId) ?? null, [estimates, openId]);
  const shown = columns.reduce((s, c) => s + c.items.length, 0);
  const stale = columns.reduce((s, c) => s + c.stale, 0);

  const addNote = useCallback(
    (est: Estimate, text: string) =>
      mutate(
        (prev) => patchRowInLists(prev as any, ["estimates"], "estimateId", est.estimateId, {
          comments: [tempComment(est.estimateId, text, me?.user?.name || "You"), ...(est.comments ?? [])],
        }) as any,
        () => addFollowUpComment(est.estimateId, text),
        { key: est.estimateId },
      ),
    [mutate, me],
  );

  if (query.loading && !query.data) {
    return (
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => <SkeletonCard key={i} />)}
      </div>
    );
  }
  if (query.error && !query.data) return <ErrorState message="Could not load sent estimates." onRetry={query.refresh} />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">Follow up on sent estimates</h2>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {shown} sent · <span className="font-semibold text-[var(--color-warning)]">{stale} need a follow-up</span> (no note in 3+ days)
            {" · "}notes feed the Analyzer AI on its next run
          </p>
        </div>
        <label className="relative ml-auto w-full sm:w-72">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search estimate, client, agent…"
            className="h-9 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo"
          />
        </label>
      </div>

      {shown === 0 ? (
        <EmptyState title={q ? "No sent estimate matches" : "No sent estimates"} description={q ? "Try another estimate number, client or agent." : "Estimates marked as sent in Zoho appear here."} />
      ) : (
        <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
          {columns.map((col) => (
            <section
              key={col.label}
              className="flex max-h-[calc(100vh-260px)] min-w-[280px] flex-1 flex-col rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)]"
            >
              <header className="border-b border-[var(--border-card)] px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[var(--bg-input)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--text-primary)]">{col.label}</span>
                  <span className="truncate text-[11px] text-[var(--text-secondary)]" title={col.name}>{col.name}</span>
                  <span className="ml-auto text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">{col.items.length}</span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                  {inrShort(col.total)} open{col.stale ? <> · <span className="text-[var(--color-warning)]">{col.stale} due</span></> : null}
                </p>
              </header>
              <div className="flex-1 space-y-2 overflow-y-auto p-2">
                {col.items.length === 0 ? (
                  <p className="px-2 py-6 text-center text-[11px] text-[var(--text-tertiary)]">Nothing sent in this region.</p>
                ) : (
                  col.items.map((e) => <FollowUpCard key={e.estimateId} estimate={e} onOpen={() => setOpenId(e.estimateId)} />)
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      {open ? <EstimateThreadDrawer estimate={open} onClose={() => setOpenId(null)} onAdd={(text) => addNote(open, text)} /> : null}
    </div>
  );
}
