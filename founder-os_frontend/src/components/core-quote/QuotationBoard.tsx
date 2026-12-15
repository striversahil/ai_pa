"use client";

// QuotationBoard — Sales → Quotation landing (2026-12-09 v2).
//
// Laid out like the CRM dispatch floor: KPI tiles, status tabs + search, region
// chips with counts, then ONE block list of quotation cards (50 a page). The
// list holds every app quotation AND every Zoho-sent estimate no app
// quotation links to (read-only). A card opens the quotation in a wide drawer
// (QuotationDrawer) or, for Zoho, the estimate thread with its items.
// List model: core-quote/queue.ts#buildQuoteList.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, FileText, RefreshCw, Search, Send, Wallet, type LucideIcon } from "lucide-react";
import { useAuth } from "@/auth/AuthContext";
import { useLiveDashboard, useLiveQuery, useOptimisticMutation, patchRowInLists } from "@/hooks/useLiveData";
import { ErrorState, Pager } from "@/components/ui";
import { inrShort } from "@/lib/format";
import { addFollowUpComment, fetchFollowUp } from "@/follow-up/api";
import { tempComment } from "@/follow-up/board";
import { fetchQuotes, QUOTE_EVENTS } from "@/core-quote/api";
import { buildQuoteList, OPEN_QUOTE_STATUSES, UNMAPPED, type QuoteListTab } from "@/core-quote/queue";
import { REGIONS } from "@/telecalling/regions";
import type { Estimate } from "@/components/zoho/types";
import { DispatchSkeleton } from "@/crm/DispatchSkeleton";
import EstimateThreadDrawer from "@/components/follow-up/EstimateThreadDrawer";
import { MemoQuotationCard } from "./QuotationCard";
import QuotationDrawer from "./QuotationDrawer";

const PAGE = 50;
const TABS: Array<{ key: QuoteListTab; label: string }> = [
  { key: "open", label: "All open" },
  { key: "draft", label: "Draft" },
  { key: "issued", label: "Issued" },
  { key: "sent", label: "Sent" },
  { key: "zoho", label: "Zoho sent" },
  { key: "accepted", label: "Accepted" },
  { key: "declined", label: "Declined" },
];
const regionName = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? "";

export default function QuotationBoard() {
  const { me } = useAuth();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<QuoteListTab>("open");
  const [region, setRegion] = useState("");
  const [page, setPage] = useState(1);
  const [openQuote, setOpenQuote] = useState<string | null>(null);
  const [openEst, setOpenEst] = useState<string | null>(null);

  const est = useLiveDashboard(useCallback(() => fetchFollowUp(), []), { events: ["estimates"] });
  const open = useLiveQuery(useCallback(() => fetchQuotes({ status: [...OPEN_QUOTE_STATUSES], limit: 100 }), []), { events: QUOTE_EVENTS });
  const closed = useLiveQuery(useCallback(() => fetchQuotes({ status: ["accepted", "declined"], limit: 100 }), []), { events: QUOTE_EVENTS });
  const { mutate } = useOptimisticMutation(est);

  const estimates = useMemo(() => est.data?.estimates ?? [], [est.data]);
  const quotes = useMemo(() => [...(open.data?.rows ?? []), ...(closed.data?.rows ?? [])], [open.data, closed.data]);
  const list = useMemo(() => buildQuoteList(quotes, estimates, { tab, region, query: q }), [quotes, estimates, tab, region, q]);
  const all = useMemo(() => buildQuoteList(quotes, estimates, { tab: "open", region: "", query: "" }), [quotes, estimates]);
  useEffect(() => setPage(1), [tab, region, q]);
  const pages = Math.max(1, Math.ceil(list.rows.length / PAGE));
  // A live write can shorten the list under the reader (e.g. accepting the last
  // row on page 3); keep the pager on a page that still exists.
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  const shown = list.rows.slice((page - 1) * PAGE, page * PAGE);
  const openEstimate = useMemo(() => estimates.find((e) => e.estimateId === openEst) ?? null, [estimates, openEst]);
  const capped = (open.data?.total ?? 0) > (open.data?.rows.length ?? 0) || (closed.data?.total ?? 0) > (closed.data?.rows.length ?? 0);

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

  const loading = (est.loading && !est.data) || (open.loading && !open.data);
  if (!loading && est.error && !est.data) return <ErrorState message="Could not load sent estimates." onRetry={est.refresh} />;
  if (!loading && open.error && !open.data) return <ErrorState message="Could not load quotations." onRetry={open.refresh} />;

  const chips = [
    { key: "", label: "All regions" },
    ...REGIONS.map((r) => ({ key: r.id as string, label: r.id as string })),
    { key: UNMAPPED, label: "Unmapped" },
  ];

  return (
    <div className="space-y-5 text-zinc-900 dark:text-zinc-100">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-bold tracking-tight">Quotations</h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Every quotation in one list — new ones start from a rates-ready enquiry in Lead Engine; Zoho-sent estimates appear read-only.
            {capped ? " Showing the newest 100 per status group." : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => { est.refresh(); open.refresh(); closed.refresh(); }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 shadow-sm hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${est.refreshing || open.refreshing || closed.refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Open" value={all.tabCounts.open} icon={FileText} accent="text-indigo-600 dark:text-indigo-400" />
        <Kpi label="Follow-up due" value={all.stale} hint="no note in 3+ days" icon={Clock} accent="text-amber-600 dark:text-amber-400" />
        <Kpi label="Sent (app + Zoho)" value={all.tabCounts.sent + all.tabCounts.zoho} icon={Send} accent="text-sky-600 dark:text-sky-400" />
        <Kpi label="Accepted" value={all.tabCounts.accepted} icon={CheckCircle2} accent="text-emerald-600 dark:text-emerald-400" />
        <Kpi label="Open value" value={inrShort(all.total)} icon={Wallet} accent="text-zinc-700 dark:text-zinc-200" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
          {TABS.map(({ key, label }) => {
            const count = list.tabCounts[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === key ? "bg-indigo-600 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                }`}
              >
                {label}
                {count > 0 && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${tab === key ? "bg-white/20" : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Quotation no., client, contact, agent…"
            className="w-72 rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/60"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {chips.map((chip) => {
          const active = region === chip.key;
          return (
            <button
              key={chip.key || "all"}
              type="button"
              onClick={() => setRegion(chip.key)}
              title={chip.key && chip.key !== UNMAPPED ? regionName(chip.key) : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
                active
                  ? "border-transparent bg-[var(--color-brand-indigo)] text-white"
                  : "border-[var(--border-card)] bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {chip.label}
              <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${active ? "bg-white/25 text-white" : "bg-[var(--surface-soft)] text-[var(--text-tertiary)]"}`}>
                {list.regionCounts[chip.key] ?? 0}
              </span>
            </button>
          );
        })}
        {list.rows.length > 0 ? (
          <span className="ml-auto text-[11px] text-zinc-500">
            {list.rows.length} quotation{list.rows.length === 1 ? "" : "s"} · {inrShort(list.total)}
            {list.stale ? <> · <span className="font-semibold text-amber-600 dark:text-amber-400">{list.stale} due</span></> : null}
          </span>
        ) : null}
      </div>

      {loading ? (
        <DispatchSkeleton />
      ) : shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
          {q ? "No quotation matches this search." : tab === "open" ? "No open quotations — open a rates-ready enquiry in Lead Engine to create one." : "No quotations in this view."}
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            {shown.map((row) => (
              <MemoQuotationCard
                key={row.key}
                row={row}
                onOpen={() => (row.kind === "app" ? setOpenQuote(row.quote.id) : setOpenEst(row.estimate.estimateId))}
              />
            ))}
          </div>
          {list.rows.length > PAGE ? (
            <Pager page={page} limit={PAGE} total={list.rows.length} totalPages={pages} onPage={setPage} noun="quotations" />
          ) : null}
        </>
      )}

      {openQuote ? <QuotationDrawer id={openQuote} onClose={() => setOpenQuote(null)} /> : null}
      {openEstimate ? (
        <EstimateThreadDrawer estimate={openEstimate} onClose={() => setOpenEst(null)} onAdd={(text) => addNote(openEstimate, text)} width="max-w-6xl" />
      ) : null}
    </div>
  );
}

function Kpi({ label, value, hint, icon: Icon, accent }: { label: string; value: React.ReactNode; hint?: string; icon: LucideIcon; accent: string }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">{label}</span>
        <Icon className={`h-4 w-4 ${accent}`} />
      </div>
      <div className={`mt-1.5 text-2xl font-bold tabular-nums ${accent}`}>{value}</div>
      {hint ? <div className="text-[10px] text-zinc-400">{hint}</div> : null}
    </div>
  );
}
