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
import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock, FileText, RefreshCw, Search, Send, Wallet, type LucideIcon } from "lucide-react";
import { useLiveEvent } from "@/hooks/useLiveData";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import { useSavedFilterViews } from "@/hooks/useSavedFilterViews";
import { usePagedQuery } from "@/hooks/usePagedQuery";
import { ActiveFilterChips, ChangesBanner, ErrorState, FilterPopover, Pager, type ActiveChip, type FilterGroup, type FilterOption } from "@/components/ui";
import { inrShort } from "@/lib/format";
import { fetchOrganizations, ORG_EVENTS } from "@/sales/organizations";
import { OPEN_QUOTE_STATUSES, UNMAPPED, UNMAPPED_ORG, quoteRow, type QuoteListTab } from "@/core-quote/queue";
import { quoteValueBounds, quoteValueLabel, reverseQuoteSort, type QuoteValueFilterState } from "@/core-quote/filters";
import { analysisChipLabel, parseAnalysisFilters, serializeAnalysisFilters, type AnalysisFilter } from "@/core-quote/analysis";
import { segmentLabel, segmentPillClass } from "@/components/SegmentChip";
import type { AnalysisField, CoreQuote } from "@/core-quote/types";
import type { QuotePage, QuoteQueryParams } from "@/core-quote/api";
import { REGIONS } from "@/telecalling/regions";
import { DispatchSkeleton } from "@/crm/DispatchSkeleton";
import { MemoQuotationCard } from "./QuotationCard";
import QuotationDrawer from "./QuotationDrawer";
import QuoteFilterExtras from "./QuoteFilterExtras";
import QuoteSortControl from "./QuoteSortControl";
import QuoteAnalysisStrip from "./QuoteAnalysisStrip";

const PAGE = 50;
const TABS: Array<{ key: QuoteListTab; label: string }> = [
  { key: "open", label: "All open" },
  { key: "sent", label: "Sent" },
  { key: "accepted", label: "Accepted" },
  { key: "declined", label: "Declined" },
  { key: "draft", label: "Draft" },
];
const regionName = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? "";
const UNMAPPED_KEY = UNMAPPED;

export default function QuotationBoard() {
  const [tab, setTab] = useState<QuoteListTab>("open");
  const [regions, setRegions] = useState<string[]>([]);
  const [orgs, setOrgs] = useState<string[]>([]);
  const [segments, setSegments] = useState<string[]>([]);
  const [sort, setSort] = useState("newest");
  const [valueFilter, setValueFilter] = useState<QuoteValueFilterState>({ op: "above", a: "", b: "" });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [followUpDue, setFollowUpDue] = useState(false);
  const [hasSo, setHasSo] = useState<string[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisFilter[]>([]);
  const [openQuote, setOpenQuote] = useState<{ id: string; initialPane?: "document" | "items" } | null>(null);
  const saved = useSavedFilterViews("quotes-board-filter-views");

  const region = regions.join(",");
  const org = orgs.join(",");
  const segment = segments.join(",");
  const valueBounds = useMemo(() => quoteValueBounds(valueFilter.op, valueFilter.a, valueFilter.b), [valueFilter]);
  const valueActive = valueBounds.valueMin !== undefined || valueBounds.valueMax !== undefined;
  const statusParam = tab === "open" ? OPEN_QUOTE_STATUSES.join(",") : tab;
  const analysisParam = serializeAnalysisFilters(analysis);
  const list = usePagedQuery<CoreQuote, QuotePage>("/core-quotes", {
    events: ["core-quotes"],
    filters: {
      status: statusParam, region, org, segment, from, to,
      valueMin: valueBounds.valueMin ?? "", valueMax: valueBounds.valueMax ?? "",
      followUpDue: followUpDue ? "1" : "", hasSo: hasSo.join(","), analysis: analysisParam, sort,
    },
    limit: PAGE,
  });
  useLiveEvent((e) => {
    if (e.type === "core-quotes" && e.action === "analysis") list.refresh();
  });
  const orgsLive = useSharedLiveQuery("sales:organizations", fetchOrganizations, { events: ORG_EVENTS, pollMs: 120_000, staleMs: 300_000 });
  const organizations = orgsLive.data?.organizations ?? [];
  const facets = list.data?.facets;
  const statusCounts = facets?.statusCounts ?? {};
  const kpis = facets?.kpis;
  const kpiUpdating = list.loading && list.hasData;
  const tabCounts: Record<QuoteListTab, number> = {
    open: kpis?.open ?? ((statusCounts.draft ?? 0) + (statusCounts.issued ?? 0) + (statusCounts.sent ?? 0)),
    draft: kpis?.draft ?? statusCounts.draft ?? 0,
    sent: kpis?.sent ?? statusCounts.sent ?? 0,
    accepted: kpis?.accepted ?? statusCounts.accepted ?? 0,
    declined: kpis?.declined ?? statusCounts.declined ?? 0,
  };
  const rows = useMemo(() => list.rows.map((q) => quoteRow(q)), [list.rows]);
  const navFilters = useMemo<QuoteQueryParams>(() => ({
    status: statusParam,
    q: list.appliedQ,
    region, org, segment, from, to,
    valueMin: valueBounds.valueMin,
    valueMax: valueBounds.valueMax,
    followUpDue,
    hasSo: hasSo.join(","),
    analysis: analysisParam,
    sort,
  }), [statusParam, list.appliedQ, region, org, segment, from, to, valueBounds, followUpDue, hasSo, analysisParam, sort]);

  useEffect(() => {
    if (list.page > list.totalPages) list.setPage(list.totalPages);
  }, [list.page, list.totalPages, list.setPage]);

  const loading = list.loading && !list.hasData;
  if (!loading && list.error && !list.hasData) return <ErrorState message="Could not load quotes." onRetry={list.refresh} />;

  const regionOptions: FilterOption[] = [
    ...REGIONS.map((r) => ({
      key: r.id as string, label: r.id as string,
      count: facets?.regionCounts?.[r.id] ?? 0, title: r.name,
    })),
    { key: UNMAPPED_KEY, label: "Unmapped", count: facets?.regionCounts?.[UNMAPPED_KEY] ?? facets?.regionCounts?.[""] ?? 0 },
  ];
  const orgOptions: FilterOption[] = [
    ...organizations.map((o) => ({
      key: o.code, label: o.shortName || o.name || o.code,
      count: facets?.orgCounts?.[o.code] ?? 0,
    })),
    { key: UNMAPPED_ORG, label: "Unmapped", count: facets?.orgCounts?.[UNMAPPED_ORG] ?? facets?.orgCounts?.[""] ?? 0 },
  ];
  const segmentOptions: FilterOption[] = [
    { key: "consumer", label: "Consumer", count: facets?.segmentCounts?.consumer ?? 0, pillClass: segmentPillClass("consumer") },
    { key: "reseller", label: "Reseller", count: facets?.segmentCounts?.reseller ?? 0, pillClass: segmentPillClass("reseller") },
    { key: "unclassified", label: "Unclassified", count: facets?.segmentCounts?.unclassified ?? 0, pillClass: segmentPillClass("") },
  ];
  const groups: FilterGroup[] = [
    { key: "segments", label: "Customer type", options: segmentOptions, selected: segments, onChange: setSegments },
    { key: "regions", label: "Regions", options: regionOptions, selected: regions, onChange: setRegions },
    ...(organizations.length > 0 || orgs.length > 0
      ? [{ key: "orgs", label: "Business units", options: orgOptions, selected: orgs, onChange: setOrgs }]
      : []),
    {
      key: "so", label: "Sales order",
      options: [{ key: "yes", label: "Linked" }, { key: "no", label: "Not linked" }],
      selected: hasSo, onChange: setHasSo,
    },
    {
      key: "flags", label: "Follow-up",
      options: [{ key: "due", label: "Due 3+ days" }],
      selected: followUpDue ? ["due"] : [],
      onChange: (next) => setFollowUpDue(next.includes("due")),
    },
  ];
  const activeChips: ActiveChip[] = [
    ...(valueActive ? [{
      key: "value",
      label: quoteValueLabel(valueFilter.op, valueFilter.a, valueFilter.b),
      onRemove: () => setValueFilter({ op: valueFilter.op, a: "", b: "" }),
    }] : []),
    ...(from ? [{ key: "from", label: `Created from ${from}`, onRemove: () => setFrom("") }] : []),
    ...(to ? [{ key: "to", label: `Created to ${to}`, onRemove: () => setTo("") }] : []),
    ...(followUpDue ? [{ key: "due", label: "Follow-up due only", onRemove: () => setFollowUpDue(false) }] : []),
    ...analysis.map((f) => ({
      key: `analysis:${f.field}`, label: analysisChipLabel(f),
      onRemove: () => setAnalysis((prev) => prev.filter((x) => x.field !== f.field)),
    })),
    ...hasSo.map((v) => ({
      key: `so:${v}`,
      label: v === "yes" ? "Sales order linked" : "Sales order not linked",
      onRemove: () => setHasSo((prev) => prev.filter((x) => x !== v)),
    })),
    ...segments.map((sg) => ({
      key: `segment:${sg}`,
      label: segmentLabel(sg === "unclassified" ? "" : sg),
      pillClass: segmentPillClass(sg === "unclassified" ? "" : sg),
      onRemove: () => setSegments((prev) => prev.filter((x) => x !== sg)),
    })),
    ...regions.map((r) => ({
      key: `region:${r}`,
      label: r === UNMAPPED_KEY ? "Unmapped region" : `${r}${regionName(r) ? ` · ${regionName(r)}` : ""}`,
      onRemove: () => setRegions((prev) => prev.filter((x) => x !== r)),
    })),
    ...orgs.map((o) => {
      const label = organizations.find((x) => x.code === o)?.shortName || organizations.find((x) => x.code === o)?.name || o;
      return { key: `org:${o}`, label, onRemove: () => setOrgs((prev) => prev.filter((x) => x !== o)) };
    }),
  ];
  const resetFilters = () => {
    setSegments([]); setRegions([]); setOrgs([]); setHasSo([]); setFollowUpDue(false); setAnalysis([]);
    setValueFilter({ op: "above", a: "", b: "" }); setFrom(""); setTo("");
  };
  const toggleAnalysis = (field: AnalysisField) => setAnalysis((prev) =>
    prev.some((f) => f.field === field) ? prev.filter((f) => f.field !== field) : [...prev, { field, reverse: false }]);
  const reverseAnalysis = (field: AnalysisField) => setAnalysis((prev) =>
    prev.some((f) => f.field === field)
      ? prev.map((f) => (f.field === field ? { ...f, reverse: !f.reverse } : f))
      : [...prev, { field, reverse: true }]);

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

      <div
        className={`grid grid-cols-2 gap-3 transition-opacity md:grid-cols-3 xl:grid-cols-5 ${kpiUpdating ? "opacity-60" : ""}`}
        aria-busy={kpiUpdating}
      >
        <Kpi label="Open" value={kpis?.open ?? 0} icon={FileText} accent="text-indigo-600 dark:text-indigo-400" />
        <Kpi label="Follow-up due" value={kpis?.stale ?? 0} hint="no note in 3+ days" icon={Clock} accent="text-amber-600 dark:text-amber-400" />
        <Kpi label="Sent" value={kpis?.sent ?? 0} icon={Send} accent="text-sky-600 dark:text-sky-400" />
        <Kpi label="Accepted" value={kpis?.accepted ?? 0} icon={CheckCircle2} accent="text-emerald-600 dark:text-emerald-400" />
        <Kpi label="Open value" value={inrShort(kpis?.openValue ?? 0)} icon={Wallet} accent="text-zinc-700 dark:text-zinc-200" />
      </div>

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 md:flex-wrap" aria-label="Quote status">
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

      {tab === "sent" ? (
        <QuoteAnalysisStrip
          counts={facets?.analysisCounts}
          active={analysis}
          onToggle={toggleAnalysis}
          onReverse={reverseAnalysis}
          filters={navFilters}
          total={list.total}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] flex-1 max-w-xl basis-full sm:basis-auto">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={list.q}
            onChange={(e) => list.setQ(e.target.value)}
            placeholder="Quote no., EST no., client, contact, agent…"
            className="w-full rounded-xl border border-zinc-200 bg-white py-2 pl-9 pr-3 text-xs shadow-sm outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/60"
          />
        </div>
        <FilterPopover
          title="Filter Quotes"
          subtitle="Value, customer type, regions and business units."
          groups={groups}
          extra={
            <QuoteFilterExtras
              value={valueFilter}
              onValueChange={setValueFilter}
              from={from}
              to={to}
              onFromChange={setFrom}
              onToChange={setTo}
            />
          }
          activeCount={activeChips.length}
          onReset={resetFilters}
          savedViews={saved.views}
          onSaveView={(label) => saved.save(label, {
            status: "",
            groups: { segments, regions, orgs, so: hasSo, flags: followUpDue ? ["due"] : [] },
            meta: { valueFilter, from, to, sort, analysis: analysisParam },
          })}
          onApplyView={(v) => {
            setSegments(Array.isArray(v.groups?.segments) ? v.groups.segments : []);
            setRegions(Array.isArray(v.groups?.regions) ? v.groups.regions : []);
            setOrgs(Array.isArray(v.groups?.orgs) ? v.groups.orgs : []);
            setHasSo(Array.isArray(v.groups?.so) ? v.groups.so : []);
            setFollowUpDue(Array.isArray(v.groups?.flags) && v.groups.flags.includes("due"));
            const meta = (v.meta ?? {}) as Record<string, unknown>;
            const vf = meta.valueFilter as Partial<QuoteValueFilterState> | undefined;
            setValueFilter({
              op: vf?.op === "below" || vf?.op === "between" ? vf.op : "above",
              a: typeof vf?.a === "string" ? vf.a : "",
              b: typeof vf?.b === "string" ? vf.b : "",
            });
            setFrom(typeof meta.from === "string" ? meta.from : "");
            setTo(typeof meta.to === "string" ? meta.to : "");
            setSort(typeof meta.sort === "string" ? meta.sort : "newest");
            setAnalysis(parseAnalysisFilters(meta.analysis));
          }}
          onDeleteView={saved.remove}
        />
        <QuoteSortControl
          value={sort}
          onChange={setSort}
          onReverse={() => setSort((s) => reverseQuoteSort(s))}
        />
        <div className="w-full text-left text-[11px] text-zinc-500 sm:ml-auto sm:w-auto sm:text-right">
          {list.total > 0 ? (
            <div>
              <span className="font-semibold text-zinc-700 dark:text-zinc-200">{list.total} quote{list.total === 1 ? "" : "s"}</span>
              {" · "}
              <span className="font-semibold text-indigo-600 dark:text-indigo-400">{inrShort(kpis?.openValue ?? 0)} open</span>
              {kpis?.stale ? <> · <span className="font-semibold text-amber-600 dark:text-amber-400">{kpis.stale} due</span></> : null}
            </div>
          ) : null}
          {list.q.trim() ? (
            <div className="text-[10px] text-zinc-400">Searching every quote · {list.total} match{list.total === 1 ? "" : "es"}</div>
          ) : null}
        </div>
      </div>

      <ActiveFilterChips chips={activeChips} onClearAll={resetFilters} />

      <ChangesBanner count={list.changes} onRefresh={list.refresh} />

      {loading ? (
        <DispatchSkeleton />
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
          {list.q.trim() ? "No quote matches this search." : tab === "open" ? "No open quotes — open a rates-ready enquiry in Lead Engine to create one." : tab === "draft" ? "No draft quotes — clone an active quote from its drawer." : "No quotes in this view."}
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            {rows.map((row) => (
              <MemoQuotationCard key={row.key} row={row} onOpen={() => setOpenQuote({ id: row.quote.id })} />
            ))}
          </div>
          <Pager page={list.page} limit={PAGE} total={list.total} totalPages={list.totalPages} onPage={list.setPage} noun="quotes" />
        </>
      )}

      {openQuote ? (
        <QuotationDrawer
          id={openQuote.id}
          initialPane={openQuote.initialPane}
          onClose={() => setOpenQuote(null)}
          onChanged={list.refresh}
          onCloned={(newId) => { setOpenQuote({ id: newId, initialPane: "items" }); setTab("draft"); list.refresh(); }}
          navFilters={navFilters}
          onNavigate={(newId) => setOpenQuote({ id: newId })}
        />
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
