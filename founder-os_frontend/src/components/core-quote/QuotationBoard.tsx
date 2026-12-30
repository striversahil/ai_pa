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
import { useEffect, useMemo, useRef, useState } from "react";
import { Clock, RefreshCw, Search } from "lucide-react";
import { canView } from "@/auth/permissions";
import { useLiveEvent } from "@/hooks/useLiveData";
import { useSharedLiveQuery } from "@/hooks/useSharedLiveQuery";
import { useSavedFilterViews } from "@/hooks/useSavedFilterViews";
import { usePagedQuery } from "@/hooks/usePagedQuery";
import { useAuth } from "@/auth/AuthContext";
import { useCampaignAccess } from "@/campaigns/api";
import { hasSalesManagerAccess } from "@/components/sales-controller-panel/helpers";
import { ActiveFilterChips, ChangesBanner, ErrorState, FilterPopover, Pager, type ActiveChip, type FilterGroup, type FilterOption } from "@/components/ui";
import { fetchOrganizations, ORG_EVENTS } from "@/sales/organizations";
import { UNMAPPED, UNMAPPED_ORG, quoteRow, type QuoteListTab } from "@/core-quote/queue";
import { quoteValueBounds, quoteValueLabel, reverseQuoteSort, type QuoteValueFilterState } from "@/core-quote/filters";
import { analysisChipLabel, parseAnalysisFilters, serializeAnalysisFilters, type AnalysisFilter } from "@/core-quote/analysis";
import { segmentLabel, segmentPillClass } from "@/components/SegmentChip";
import type { AnalysisField, CoreQuote } from "@/core-quote/types";
import type { QuotePage, QuoteQueryParams } from "@/core-quote/api";
import { REGIONS } from "@/telecalling/regions";
import { DispatchSkeleton } from "@/crm/DispatchSkeleton";
import QuotationTable from "./QuotationTable";
import { useQuoteRowActions } from "@/core-quote/useQuoteRowActions";
import QuotationDrawer from "./QuotationDrawer";
import QuoteFilterExtras from "./QuoteFilterExtras";
import QuoteSortControl from "./QuoteSortControl";
import QuoteAnalysisStrip from "./QuoteAnalysisStrip";
import EscalateQuoteModal from "./EscalateQuoteModal";
import type { QuoteDelegation } from "@/core-quote/delegation-types";

const PAGE = 50;
type BoardTab = QuoteListTab | "delegated";
const TABS: Array<{ key: BoardTab; label: string }> = [
  { key: "sent", label: "Sent" },
  { key: "delegated", label: "Escalated to me" },
  { key: "accepted", label: "Accepted" },
  { key: "declined", label: "Declined" },
  { key: "draft", label: "Draft" },
];
const regionName = (id: string) => REGIONS.find((r) => r.id === id)?.name ?? "";
const UNMAPPED_KEY = UNMAPPED;

export default function QuotationBoard({ preferEscalated = false }: { preferEscalated?: boolean }) {
  const [tab, setTab] = useState<BoardTab>("sent");
  const [escalating, setEscalating] = useState<{ id: string; quoteNo: string; clientName: string; delegation: QuoteDelegation | null } | null>(null);
  const [regions, setRegions] = useState<string[]>([]);
  const [orgs, setOrgs] = useState<string[]>([]);
  const [segments, setSegments] = useState<string[]>([]);
  const [sort, setSort] = useState("priority");
  const [followUpDue, setFollowUpDue] = useState(false);
  const [valueFilter, setValueFilter] = useState<QuoteValueFilterState>({ op: "above", a: "", b: "" });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [analysis, setAnalysis] = useState<AnalysisFilter[]>([]);
  const [openQuote, setOpenQuote] = useState<{ id: string; initialPane?: "document" | "items"; focusNotes?: boolean } | null>(null);
  const saved = useSavedFilterViews("quotes-board-filter-views");

  const { me } = useAuth();
  const canWriteQuotes = canView(me, "telecalling");
  const isSalesManager = hasSalesManagerAccess(me);
  const campaignAccess = useCampaignAccess(!isSalesManager);
  const canCopyAnalysis = isSalesManager || !!campaignAccess?.canView;
  const region = regions.join(",");
  const org = orgs.join(",");
  const segment = segments.join(",");
  const valueBounds = useMemo(() => quoteValueBounds(valueFilter.op, valueFilter.a, valueFilter.b), [valueFilter]);
  const valueActive = valueBounds.valueMin !== undefined || valueBounds.valueMax !== undefined;
  const statusParam = tab === "delegated" ? "sent" : tab;
  const analysisParam = serializeAnalysisFilters(analysis);
  const list = usePagedQuery<CoreQuote, QuotePage>("/core-quotes", {
    events: ["core-quotes"],
    filters: {
      status: statusParam, region, org, segment, from, to,
      valueMin: valueBounds.valueMin ?? "", valueMax: valueBounds.valueMax ?? "",
      followUpDue: followUpDue ? "1" : "", analysis: analysisParam, sort,
      delegatedToMe: tab === "delegated" ? "1" : "",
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
  const tabCounts: Record<BoardTab, number> = {
    draft: kpis?.draft ?? statusCounts.draft ?? 0,
    sent: kpis?.sent ?? statusCounts.sent ?? 0,
    accepted: kpis?.accepted ?? statusCounts.accepted ?? 0,
    declined: kpis?.declined ?? statusCounts.declined ?? 0,
    delegated: list.data?.delegatedToMeCount ?? 0,
  };
  const rows = useMemo(() => list.rows.map((q) => quoteRow(q)), [list.rows]);
  const navFilters = useMemo<QuoteQueryParams>(() => ({
    status: statusParam,
    q: list.appliedQ,
    region, org, segment, from, to,
    valueMin: valueBounds.valueMin,
    valueMax: valueBounds.valueMax,
    analysis: analysisParam,
    sort,
    delegatedToMe: tab === "delegated" ? "1" : "",
  }), [statusParam, list.appliedQ, region, org, segment, from, to, valueBounds, followUpDue, analysisParam, sort, tab]);
  const actions = useQuoteRowActions(list.refresh);

  const pickedTab = useRef(!preferEscalated);
  useEffect(() => {
    if (pickedTab.current || !preferEscalated || list.loading || !list.data) return;
    pickedTab.current = true;
    if ((list.data.delegatedToMeCount ?? 0) > 0) setTab("delegated");
  }, [preferEscalated, list.loading, list.data]);
  const chooseTab = (key: BoardTab) => { pickedTab.current = true; setTab(key); };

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
  ];
  const activeChips: ActiveChip[] = [
    ...(valueActive ? [{
      key: "value",
      label: quoteValueLabel(valueFilter.op, valueFilter.a, valueFilter.b),
      onRemove: () => setValueFilter({ op: valueFilter.op, a: "", b: "" }),
    }] : []),
    ...(from ? [{ key: "from", label: `Created from ${from}`, onRemove: () => setFrom("") }] : []),
    ...(to ? [{ key: "to", label: `Created to ${to}`, onRemove: () => setTo("") }] : []),
    ...(followUpDue ? [{ key: "due", label: "Follow-up due", onRemove: () => setFollowUpDue(false) }] : []),
    ...analysis.map((f) => ({
      key: `analysis:${f.field}`, label: analysisChipLabel(f),
      onRemove: () => setAnalysis((prev) => prev.filter((x) => x.field !== f.field)),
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
    setSegments([]); setRegions([]); setOrgs([]); setAnalysis([]); setFollowUpDue(false);
    setValueFilter({ op: "above", a: "", b: "" }); setFrom(""); setTo("");
  };
  const toggleAnalysis = (field: AnalysisField) => {
    setTab("sent");
    setAnalysis((prev) => prev.some((f) => f.field === field)
      ? prev.filter((f) => f.field !== field) : [...prev, { field, reverse: false }]);
  };
  const reverseAnalysis = (field: AnalysisField) => {
    setTab("sent");
    setAnalysis((prev) => prev.some((f) => f.field === field)
      ? prev.map((f) => (f.field === field ? { ...f, reverse: !f.reverse } : f))
      : [...prev, { field, reverse: true }]);
  };

  return (
    <div className="space-y-5 text-zinc-900 dark:text-zinc-100">
      <header className="flex flex-wrap items-center gap-3">
        <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-xl border border-zinc-200 bg-white p-1 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60 md:flex-wrap" aria-label="Quote status">
          {TABS.map(({ key, label }) => {
            const count = tabCounts[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => chooseTab(key)}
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
        <button
          type="button"
          onClick={list.refresh}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 shadow-sm hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${list.refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      {tab !== "delegated" ? (
        <QuoteAnalysisStrip
          counts={facets?.analysisCounts}
          active={analysis}
          onToggle={toggleAnalysis}
          onReverse={reverseAnalysis}
          filters={{ ...navFilters, status: "sent" }}
          total={tabCounts.sent}
          updating={kpiUpdating}
          canCopy={canCopyAnalysis}
          sentValue={facets?.sentValue ?? 0}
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
            groups: { segments, regions, orgs },
            meta: { valueFilter, from, to, sort, analysis: analysisParam, followUpDue },
          })}
          onApplyView={(v) => {
            setSegments(Array.isArray(v.groups?.segments) ? v.groups.segments : []);
            setRegions(Array.isArray(v.groups?.regions) ? v.groups.regions : []);
            setOrgs(Array.isArray(v.groups?.orgs) ? v.groups.orgs : []);
            const meta = (v.meta ?? {}) as Record<string, unknown>;
            const vf = meta.valueFilter as Partial<QuoteValueFilterState> | undefined;
            setValueFilter({
              op: vf?.op === "below" || vf?.op === "between" ? vf.op : "above",
              a: typeof vf?.a === "string" ? vf.a : "",
              b: typeof vf?.b === "string" ? vf.b : "",
            });
            setFrom(typeof meta.from === "string" ? meta.from : "");
            setTo(typeof meta.to === "string" ? meta.to : "");
            setSort(typeof meta.sort === "string" ? meta.sort : "priority");
            setAnalysis(parseAnalysisFilters(meta.analysis));
            setFollowUpDue(meta.followUpDue === true);
          }}
          onDeleteView={saved.remove}
        />
        {tab === "sent" ? (
          <button
            type="button"
            onClick={() => setFollowUpDue((v) => !v)}
            aria-pressed={followUpDue}
            title="Show overdue, due-today and unattended follow-ups"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-sm transition-colors ${
              followUpDue
                ? "border-amber-400 bg-amber-50 text-amber-700 dark:border-amber-500/50 dark:bg-amber-950/30 dark:text-amber-300"
                : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
            }`}
          >
            <Clock className="h-3.5 w-3.5" /> Follow-up due
          </button>
        ) : null}
        <QuoteSortControl
          value={sort}
          onChange={setSort}
          onReverse={() => setSort((s) => reverseQuoteSort(s))}
        />
        <span className="ml-auto text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
          {list.total} quote{list.total === 1 ? "" : "s"}
        </span>
      </div>

      <ActiveFilterChips chips={activeChips} onClearAll={resetFilters} />

      <ChangesBanner count={list.changes} onRefresh={list.refresh} />

      {loading ? (
        <DispatchSkeleton />
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700">
          {list.q.trim() ? "No quote matches this search." : tab === "delegated" ? "No open quotations are escalated to you." : tab === "sent" ? "No sent quotes — open a rates-ready enquiry in Lead Engine to create one." : tab === "draft" ? "No draft quotes — clone an active quote from its drawer." : "No quotes in this view."}
        </div>
      ) : (
        <>
          <QuotationTable
            rows={rows}
            sent={tab === "sent" || tab === "delegated"}
            queueMode={tab === "delegated"}
            onOpen={(id, focusNotes) => setOpenQuote({ id, focusNotes })}
            onCall={actions.callQuote}
            onSaveFollowup={actions.saveFollowup}
            onEscalate={(id) => {
              const q = list.rows.find((row) => row.id === id);
              if (!q) return;
              setEscalating({
                id: q.id, quoteNo: q.quoteNo, clientName: q.clientName,
                delegation: q.delegation ?? null,
              });
            }}
            callBusy={actions.callBusy}
            notice={actions.notice}
          />
          <Pager page={list.page} limit={PAGE} total={list.total} totalPages={list.totalPages} onPage={list.setPage} noun="quotes" />
        </>
      )}

      {escalating ? (
        <EscalateQuoteModal
          quoteId={escalating.id}
          quoteNo={escalating.quoteNo}
          clientName={escalating.clientName}
          initialView={{ current: escalating.delegation, history: [] }}
          onClose={() => setEscalating(null)}
          onDone={() => { list.refresh(); }}
        />
      ) : null}

      {openQuote ? (
        <QuotationDrawer
          id={openQuote.id}
          canWrite={canWriteQuotes}
          initialPane={openQuote.initialPane}
          onClose={() => setOpenQuote(null)}
          onChanged={list.refresh}
          focusNotes={!!openQuote.focusNotes}
          onCloned={(newId) => { setOpenQuote({ id: newId, initialPane: "items" }); setTab("draft"); list.refresh(); }}
          navFilters={navFilters}
          onNavigate={(newId) => setOpenQuote({ id: newId })}
        />
      ) : null}
    </div>
  );
}
