"use client";

// QuotationBoard — Sales → Quotation (2026-12-09; was Follow up).
//
// Region columns (R1–R4 + Unmapped) holding every OPEN app quotation (draft /
// issued / sent) AND every Zoho-sent estimate no app quotation is linked to,
// stalest follow-up first. An app card opens QuotationDrawer (document, PDF,
// items, notes, accept/decline); a Zoho card opens the existing estimate
// thread with its items read-only. Board model: core-quote/queue.ts#buildBoard.
import React, { useCallback, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useAuth } from "@/auth/AuthContext";
import { useLiveDashboard, useLiveQuery, useOptimisticMutation, patchRowInLists } from "@/hooks/useLiveData";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui";
import { inrShort } from "@/lib/format";
import { addFollowUpComment, fetchFollowUp } from "@/follow-up/api";
import { tempComment } from "@/follow-up/board";
import { fetchQuotes, QUOTE_EVENTS } from "@/core-quote/api";
import { buildBoard, OPEN_QUOTE_STATUSES } from "@/core-quote/queue";
import type { Estimate } from "@/components/zoho/types";
import FollowUpCard from "@/components/follow-up/FollowUpCard";
import EstimateThreadDrawer from "@/components/follow-up/EstimateThreadDrawer";
import QuotationCard from "./QuotationCard";
import QuotationDrawer from "./QuotationDrawer";

export default function QuotationBoard() {
  const { me } = useAuth();
  const [q, setQ] = useState("");
  const [openQuote, setOpenQuote] = useState<string | null>(null);
  const [openEst, setOpenEst] = useState<string | null>(null);

  const est = useLiveDashboard(useCallback(() => fetchFollowUp(), []), { events: ["estimates"] });
  const quotes = useLiveQuery(useCallback(() => fetchQuotes({ status: [...OPEN_QUOTE_STATUSES], limit: 100 }), []), { events: QUOTE_EVENTS });
  const { mutate } = useOptimisticMutation(est);
  const estimates = useMemo(() => est.data?.estimates ?? [], [est.data]);
  const columns = useMemo(() => buildBoard(quotes.data?.rows ?? [], estimates, q), [quotes.data, estimates, q]);
  const openEstimate = useMemo(() => estimates.find((e) => e.estimateId === openEst) ?? null, [estimates, openEst]);
  const shown = columns.reduce((s, c) => s + c.cards.length, 0);
  const stale = columns.reduce((s, c) => s + c.stale, 0);
  const capped = (quotes.data?.total ?? 0) > (quotes.data?.rows.length ?? 0);

  const addNote = useCallback(
    (e: Estimate, text: string) =>
      mutate(
        (prev) => patchRowInLists(prev as any, ["estimates"], "estimateId", e.estimateId, {
          comments: [tempComment(e.estimateId, text, me?.user?.name || "You"), ...(e.comments ?? [])],
        }) as any,
        () => addFollowUpComment(e.estimateId, text),
        { key: e.estimateId },
      ),
    [mutate, me],
  );

  if ((est.loading && !est.data) || (quotes.loading && !quotes.data)) {
    return (
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => <SkeletonCard key={i} />)}
      </div>
    );
  }
  if (est.error && !est.data) return <ErrorState message="Could not load sent estimates." onRetry={est.refresh} />;
  if (quotes.error && !quotes.data) return <ErrorState message="Could not load quotations." onRetry={quotes.refresh} />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">Quotations</h2>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {shown} open · <span className="font-semibold text-[var(--color-warning)]">{stale} need a follow-up</span> (no note in 3+ days)
            {" · "}new quotations start from Quick Capture → Ready to quote
            {capped ? " · showing the newest 100 app quotations" : ""}
          </p>
        </div>
        <label className="relative ml-auto w-full sm:w-72">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search quotation, estimate, client…"
            className="h-9 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo"
          />
        </label>
      </div>

      {shown === 0 ? (
        <EmptyState title={q ? "No quotation matches" : "No open quotations"} description={q ? "Try another number, client or agent." : "Create one from Quick Capture → Ready to quote. Zoho-sent estimates also appear here."} />
      ) : (
        <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
          {columns.map((col) => (
            <section key={col.label} className="flex max-h-[calc(100vh-260px)] min-w-[280px] flex-1 flex-col rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)]">
              <header className="border-b border-[var(--border-card)] px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-[var(--bg-input)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--text-primary)]">{col.label}</span>
                  <span className="truncate text-[11px] text-[var(--text-secondary)]" title={col.name}>{col.name}</span>
                  <span className="ml-auto text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">{col.cards.length}</span>
                </div>
                <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                  {inrShort(col.total)} open{col.stale ? <> · <span className="text-[var(--color-warning)]">{col.stale} due</span></> : null}
                </p>
              </header>
              <div className="flex-1 space-y-2 overflow-y-auto p-2">
                {col.cards.length === 0 ? (
                  <p className="px-2 py-6 text-center text-[11px] text-[var(--text-tertiary)]">Nothing open in this region.</p>
                ) : (
                  col.cards.map((c) =>
                    c.kind === "app"
                      ? <QuotationCard key={c.key} quote={c.quote} onOpen={() => setOpenQuote(c.quote.id)} />
                      : <FollowUpCard key={c.key} estimate={c.estimate} onOpen={() => setOpenEst(c.estimate.estimateId)} />,
                  )
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      {openQuote ? <QuotationDrawer id={openQuote} onClose={() => setOpenQuote(null)} /> : null}
      {openEstimate ? <EstimateThreadDrawer estimate={openEstimate} onClose={() => setOpenEst(null)} onAdd={(text) => addNote(openEstimate, text)} /> : null}
    </div>
  );
}
