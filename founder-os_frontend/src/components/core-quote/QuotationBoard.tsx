"use client";

// QuotationBoard — Sales → Quotes landing (local-only since 2026-12-16).
//
// Laid out like the CRM dispatch floor: KPI tiles, status tabs + search, region
// chips with counts, then ONE block list of quote cards (50 a page). Every row
// is a local quote — new ones are created `sent` from a rates-ready enquiry in
// Lead Engine. A card opens the quote in a wide drawer (document + notes).
//
// Paging + search run on the SERVER (usePagedQuery): search covers the whole
// quote table including the linked Enquiry's EST number, so a backfilled
// quote like EST-024119 (quote no EST-26110129) is always findable.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, FileText, RefreshCw, Search, Send, Wallet, type LucideIcon } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import { usePagedQuery } from "@/hooks/usePagedQuery";
import { ChangesBanner, ErrorState, FilterChips, Pager } from "@/components/ui";
import { inrShort } from "@/lib/format";
import { fetchOrganizations, ORG_EVENTS } from "@/sales/organizations";
import { OPEN_QUOTE_STATUSES, UNMAPPED, UNMAPPED_ORG, quoteRow, type QuoteListTab } from "@/core-quote/queue";
import type { CoreQuote } from "@/core-quote/types";
import type { QuotePage } from "@/core-quote/api";
import { REGIONS } from "@/telecalling/regions";
import { DispatchSkeleton } from "@/crm/DispatchSkeleton";
import { MemoQuotationCard } from "./QuotationCard";
import QuotationDrawer from "./QuotationDrawer";

const PAGE = 50;
const TABS: Array<{ key: QuoteListTab; label: string }> = [
  { key: "open", label: "All open" },
  { key: "sent", label: "Sent" },
  { key: "accepted", label: "Accepted" },
  { key: "declined", label: "Declined" },
];
const regionName = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? "";

export default function QuotationBoard() {
  const [tab, setTab] = useState<QuoteListTab>("open");
  const [region, setRegion] = useState("");
  const [org, setOrg] = useState("");
  const [openQuote, setOpenQuote] = useState<string | null>(null);

  const statusParam = tab === "open" ? OPEN_QUOTE_STATUSES.join(",") : tab;
  const list = usePagedQuery<CoreQuote, QuotePage>("/core-quotes", {
    events: ["core-quotes"],
    filters: { status: statusParam, region, org },
    limit: PAGE,
  });
  const orgs = useSharedLiveQuery("sales:organizations", fetchOrganizations, { events: ORG_EVENTS, pollMs: 120_000, staleMs: 300_000 });
  const organizations = orgs.data?.organizations ?? [];
  const facets = list.data?.facets;
  const statusCounts = facets?.statusCounts ?? {};
  const tabCounts: Record<QuoteListTab, number> = {
    open: (statusCounts.draft ?? 0) + (statusCounts.issued ?? 0) + (statusCounts.sent ?? 0),
    sent: statusCounts.sent ?? 0,
    accepted: statusCounts.accepted ?? 0,
    declined: statusCounts.declined ?? 0,
  };
  const rows = useMemo(() => list.rows.map((q) => quoteRow(q)), [list.rows]);

  useEffect(() => {
    if (list.page > list.totalPages) list.setPage(list.totalPages);
  }, [list.page, list.totalPages, list.setPage]);

  const loading = list.loading && !list.hasData;
  if (!loading && list.error && !list.hasData) return <ErrorState message="Could not load quotes." onRetry={list.refresh} />;

  const chips = [
    { key: "", label: "All regions" },
    ...REGIONS.map((r) => ({ key: r.id as string, label: r.id as string })),
    { key: UNMAPPED, label: "Unmapped" },
  ];
  const orgChips = [
    { key: "", label: "All business units" },
    ...organizations.map((o) => ({ key: o.code, label: o.shortName || o.name || o.code })),
    { key: UNMAPPED_ORG, label: "Unmapped" },
  ];

  return (
    <div className="space-y-5 text-zinc-900 dark:text-zinc-100">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-bold tracking-tight">Quotes</h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Every quote in one list — created from a rates-ready enquiry in Lead Engine and sent in one step. Accept one to raise its Sales Order. Search covers every quote, including original EST numbers.
          </p>
        </div>
        <button
          type="button"
          onClick={list.refresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 shadow-sm hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${list.refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Kpi label="Open" value={tabCounts.open} icon={FileText} accent="text-indigo-600 dark:text-indigo-400" />
        <Kpi label="Follow-up due" value={facets?.stale ?? 0} hint="no note in 3+ days" icon={Clock} accent="text-amber-600 dark:text-amber-400" />
        <Kpi label="Sent" value={tabCounts.sent} icon={Send} accent="text-sky-600 dark:text-sky-400" />
        <Kpi label="Accepted" value={tabCounts.accepted} icon={CheckCircle2} accent="text-emerald-600 dark:text-emerald-400" />
        <Kpi label="Open value" value={inrShort(facets?.openValue ?? 0)} icon={Wallet} accent="text-zinc-700 dark:text-zinc-200" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
          {TABS.map(({ key, label }) => {
            const count = tabCounts[key];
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
            value={list.q}
            onChange={(e) => list.setQ(e.target.value)}
            placeholder="Quote no., EST no., client, contact, agent…"
            className="w-80 rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/60"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <FilterChips
          ariaLabel="Region"
          chips={chips.map((c) => ({ ...c, count: facets?.regionCounts?.[c.key] ?? 0 }))}
          active={region}
          onPick={setRegion}
          titleOf={(k) => (k && k !== UNMAPPED ? regionName(k) : undefined)}
        />
        {list.total > 0 ? (
          <span className="ml-auto text-[11px] text-zinc-500">
            {list.total} quote{list.total === 1 ? "" : "s"} · {inrShort(facets?.openValue ?? 0)} open
            {facets?.stale ? <> · <span className="font-semibold text-amber-600 dark:text-amber-400">{facets.stale} due</span></> : null}
          </span>
        ) : null}
      </div>

      {organizations.length > 0 ? (
        <FilterChips
          ariaLabel="Business unit"
          chips={orgChips.map((c) => ({ ...c, count: facets?.orgCounts?.[c.key] ?? 0 }))}
          active={org}
          onPick={setOrg}
        />
      ) : null}

      <ChangesBanner count={list.changes} onRefresh={list.refresh} />

      {loading ? (
        <DispatchSkeleton />
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
          {list.q.trim() ? "No quote matches this search." : tab === "open" ? "No open quotes — open a rates-ready enquiry in Lead Engine to create one." : "No quotes in this view."}
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            {rows.map((row) => (
              <MemoQuotationCard key={row.key} row={row} onOpen={() => setOpenQuote(row.quote.id)} />
            ))}
          </div>
          <Pager page={list.page} limit={PAGE} total={list.total} totalPages={list.totalPages} onPage={list.setPage} noun="quotes" />
        </>
      )}

      {openQuote ? <QuotationDrawer id={openQuote} onClose={() => setOpenQuote(null)} /> : null}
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
