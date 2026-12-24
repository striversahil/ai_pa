import React, { useMemo, useState } from "react";
import { Agent, Enquiry } from "../types";
import FilterControls from "./FilterControls";
import EnquiryRowItem from "./EnquiryRowItem";
import { Button, Card, EmptyState, Skeleton, TabBar } from "./ui";
import { enquiryRateState } from "@/enquiry/rate-state";
import { useEnquirySearch } from "@/hooks/useEnquirySearch";
import { useSessionStorage } from "@/hooks/useSessionStorage";
import { filterLeadRows, leadFilterCounts, type LeadFilter } from "@/enquiry/lead-filter";
import type { EnquiryQueryStatus } from "@/enquiry-threads/query-status";

/** Quotation created (local quote, or a legacy sent estimate) and not back in
 *  Lead Stage for a revision — the SAME `sent` the row's status chip reads
 *  (2026-12-17: the stage filter no longer depends on a Zoho "marked as sent"). */
const quotationCreated = (e: Enquiry): boolean => enquiryRateState(e).sent;

/** Search haystack: EST No. (with or without the EST- prefix, partial digits),
 *  daily No, source, lead fields, title/description, items, lead name. */
function matchesSearch(e: Enquiry, query: string, agentName: string): boolean {
  const parts: string[] = [
    e.clientCompany ?? "", e.title ?? "", e.contactName ?? "", e.estNumber ?? "",
    (e as any).enquiryNumber ?? "", (e as any).sourceLead ?? "", (e as any).location ?? "",
    e.contactPhone ?? "", (e as any).contactEmail ?? "", e.description ?? "", e.source ?? "",
    String(e.dailyNo ?? ""), (e as any).quoteNo ?? "",
    ...(((e as any).items ?? []) as any[]).flatMap((it: any) => [it?.name ?? "", it?.qty ?? "", it?.spec ?? "", it?.verbatim ?? ""]),
    agentName,
  ];
  if (parts.join(" ").toLowerCase().includes(query)) return true;
  const digits = query.replace(/\D/g, "");
  return digits.length >= 3 && (e.estNumber ?? "").replace(/\D/g, "").includes(digits);
}

interface EnquiryListProps {
  enquiries: Enquiry[];
  agents: Agent[];
  redacted?: boolean;
  currentAgentId?: string | null;
  isAdmin?: boolean;
  /** Pending-only queue (procurement/management): {label, predicate}. When
   *  provided, the list defaults to pending items with an "All" toggle. */
  queueToggle?: { pendingLabel: string; isPending: (e: Enquiry) => boolean };
  /** Open queries per enquiry (Sales desk): row shows asked / answered. */
  queryStatus?: Map<string, EnquiryQueryStatus>;
  /** Queried enquiries that are not in the loaded queue (sent rows found by id). */
  extraRows?: Enquiry[];
  onViewDetail: (enquiryId: string) => void;
  onOpenCreate: () => void;
  onExportCSV: () => void;
  onImportCSV: (e: React.ChangeEvent<HTMLInputElement>) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  triggerCSVInput: () => void;
}

const PAGE_SIZE_OPTIONS = [50, 100, 200] as const;
const LEAD_VIEW_KEY = "lead_engine_view_v1";
const LEAD_FILTER_KEYS: readonly LeadFilter[] = ["all", "fixspec", "ratesready", "queries"];

interface LeadListView {
  searchQuery: string;
  agentFilter: string;
  sourceFilter: string;
  leadFilter: LeadFilter;
  page: number;
  pageSize: number;
}

const LEAD_VIEW_DEFAULTS: LeadListView = {
  searchQuery: "", agentFilter: "all", sourceFilter: "all", leadFilter: "all", page: 1, pageSize: 50,
};

// Sales Lead Engine list (2026-12-17). The store holds every Lead Stage
// enquiry (no quotation yet, or a quoted enquiry back from Quote Stage for a
// revision) plus the newest quoted ones. There is no day navigator: anything
// else — older quotes, won, lost — is found with the search box, which matches
// loaded rows instantly and searches the whole database in the background
// (same contract as Management Review).
//
// View persistence (founder ask 2026-12-18): search, agent/source filters, the
// stage lens, page and page size live in sessionStorage, so opening an enquiry
// (detail unmounts this list), switching Quick Capture ↔ Enquiries, or leaving
// for another Sales tab and returning restores the exact view.
export default function EnquiryList({
  enquiries, agents, redacted = false, queueToggle, queryStatus, extraRows,
  onViewDetail, onOpenCreate, onImportCSV, fileInputRef,
}: EnquiryListProps) {
  const [view, setView] = useSessionStorage<LeadListView>(LEAD_VIEW_KEY, LEAD_VIEW_DEFAULTS);
  const { searchQuery, agentFilter, sourceFilter, page } = view;
  const leadFilter: LeadFilter = LEAD_FILTER_KEYS.includes(view.leadFilter) ? view.leadFilter : "all";
  const pageSize = (PAGE_SIZE_OPTIONS as readonly number[]).includes(view.pageSize) ? view.pageSize : 50;
  const [queueOnly] = useState(true);
  const setSearchQuery = (v: string) => setView(prev => ({ ...prev, searchQuery: v, page: 1 }));
  const setAgentFilter = (v: string) => setView(prev => ({ ...prev, agentFilter: v, page: 1 }));
  const setSourceFilter = (v: string) => setView(prev => ({ ...prev, sourceFilter: v, page: 1 }));
  const setLeadFilter = (v: LeadFilter) => setView(prev => ({ ...prev, leadFilter: v, page: 1 }));
  const setPage = (p: number) => setView(prev => ({ ...prev, page: p }));
  const setPageSize = (n: number) => setView(prev => ({ ...prev, pageSize: n, page: 1 }));
  const query = searchQuery.trim().toLowerCase();
  // Agent/source filters stay visible and apply to database search too, so a
  // search inside "one agent" does not spend the top-50 cap on other leads.
  const db = useEnquirySearch(searchQuery, { agentId: agentFilter, source: sourceFilter });

  const agentNameById = useMemo(() => new Map(agents.map(a => [a.id, (a.name || "").toLowerCase()])), [agents]);
  const hasOpenQuery = (e: Enquiry) => (queryStatus?.get(e.id)?.open ?? 0) > 0;
  // Open queries per enquiry — the Queries lens + its badge.
  const openByEnquiry = useMemo(() => {
    const m = new Map<string, number>();
    queryStatus?.forEach((v, id) => { if (v.open > 0) m.set(id, v.open); });
    return m;
  }, [queryStatus]);

  // Search mode: every stage, loaded matches first (instant), then the
  // database's matches merged in without duplicates. The lead/source filters
  // apply here too (the agent dropdown stays usable while searching).
  const searchRows = useMemo(() => {
    if (!query) return [];
    const matchesFilters = (e: Enquiry) =>
      (agentFilter === "all" || e.assignedAgentId === agentFilter)
      && (sourceFilter === "all" || (e.source || "TL") === sourceFilter);
    const local = enquiries.filter(e => matchesFilters(e) && matchesSearch(e, query, agentNameById.get(e.assignedAgentId) ?? ""));
    const seen = new Set(local.map(e => e.id));
    return [...local, ...db.rows.filter(e => !seen.has(e.id) && matchesFilters(e))];
  }, [query, enquiries, db.rows, agentNameById, agentFilter, sourceFilter]);

  // The desk's actionable pool: the complete pending queue + queried rows
  // fetched by id (a sent enquiry with an open query is not in the queue
  // payload). Quoted rows only enter through an open query, exactly like the
  // old "Lead stage" view; otherwise they are found by search.
  const baseRows = useMemo(() => {
    const extra = (extraRows ?? []).filter((e) => !enquiries.some((x) => x.id === e.id));
    const pool = [...enquiries, ...extra];
    const inQueue = queueToggle && queueOnly ? pool.filter(queueToggle.isPending) : pool;
    return inQueue.filter((e) => {
      if (agentFilter !== "all" && e.assignedAgentId !== agentFilter) return false;
      if (sourceFilter !== "all" && (e.source || "TL") !== sourceFilter) return false;
      return !quotationCreated(e) || (queryStatus?.get(e.id)?.open ?? 0) > 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enquiries, extraRows, agentFilter, sourceFilter, queueToggle, queueOnly, queryStatus]);

  const counts = useMemo(() => leadFilterCounts(baseRows, openByEnquiry), [baseRows, openByEnquiry]);

  const filteredEnquiries = useMemo(() => {
    if (query) return searchRows;
    const rows = filterLeadRows(baseRows, leadFilter, openByEnquiry);
    // Answered queries first (Sales owes the next step), then open queries,
    // then newest.
    const rank = (e: Enquiry) => {
      const s = queryStatus?.get(e.id);
      return s?.answered ? 2 : s?.open ? 1 : 0;
    };
    return [...rows].sort((a, b) => rank(b) - rank(a) || String(b.createdAt).localeCompare(String(a.createdAt)));
  }, [query, searchRows, baseRows, leadFilter, openByEnquiry, queryStatus]);

  const totalPages = Math.max(1, Math.ceil(filteredEnquiries.length / pageSize));
  const pageClamped = Math.min(Math.max(1, page), totalPages);
  const visibleEnquiries = filteredEnquiries.slice((pageClamped - 1) * pageSize, pageClamped * pageSize);
  const shown = filteredEnquiries.length;
  const searchingDb = !!query && query.length >= 2 && db.searching;
  const leadNote: Record<LeadFilter, string> = { all: " in Lead Stage", fixspec: " · fix spec", ratesready: " · rates ready", queries: " · queries" };
  const viewNote = query
    ? ` matching “${searchQuery.trim()}”${db.capped ? " · top 50 from the database" : ""}`
    : leadNote[leadFilter];

  return (
    <div className="space-y-4 animate-fade-in">
      <input type="file" ref={fileInputRef} onChange={onImportCSV} accept=".csv" className="hidden" />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-section tracking-tight text-[var(--text-primary)]">Lead enquiries</h2>
          <p className="mt-0.5 text-caption text-[var(--text-secondary)]">Every enquiry in Lead Stage — waiting for a quotation, or back from Quote Stage for a revision. Search to find any other enquiry.</p>
        </div>
        {!redacted && (
          <Button variant="primary" onClick={onOpenCreate} icon={<svg fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>}>
            New enquiry
          </Button>
        )}
      </div>

      <Card padded={false}>
        <div className="p-3 md:px-4">
          <FilterControls
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            searchPlaceholder="Search EST No., enquiry no., client, phone, item… (all enquiries)"
            agentFilter={agentFilter}
            setAgentFilter={setAgentFilter}
            agents={agents}
            hideAgentFilter={redacted}
            sourceFilter={sourceFilter}
            setSourceFilter={redacted ? undefined : setSourceFilter}
          />
        </div>
      </Card>

      {/* Horizontal lenses — All is the default; Fix Spec carries the red
          pending-item count. Hidden while searching (the match set spans every
          stage, so the lenses make no sense there). */}
      {!query && (
        <TabBar<LeadFilter>
          variant="segmented"
          ariaLabel="Lead stage"
          items={[
            { key: "all", label: "All", count: counts.all, title: "Every enquiry in Lead Stage" },
            { key: "fixspec", label: "Fix Spec", count: counts.fixspec, tone: "danger", title: "Items Sales must fix before they can be priced" },
            { key: "ratesready", label: "Rates Ready", count: counts.ratesready, title: "Every line priced — ready to quote, or return to Quote Stage" },
            { key: "queries", label: "Queries", count: counts.queries, title: "Open queries still waiting to be resolved" },
          ]}
          active={leadFilter}
          onChange={setLeadFilter}
          className="w-fit"
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-caption font-medium text-[var(--text-secondary)]">
          <span><span className="font-bold text-[var(--text-primary)]">{shown}</span> {shown === 1 ? "enquiry" : "enquiries"}{viewNote}</span>
          {searchingDb && (
            <span className="inline-flex items-center gap-1.5 text-[var(--color-brand-indigo)]">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
              Searching all enquiries…
            </span>
          )}
        </span>
        <label className="flex items-center gap-2 text-caption font-medium text-[var(--text-secondary)]">
          Rows
          <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="h-8 cursor-pointer rounded-[var(--radius-sm)] border border-[var(--border-card)] bg-[var(--bg-input)] px-2 text-caption font-semibold text-[var(--text-primary)] outline-none">
            {PAGE_SIZE_OPTIONS.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {shown === 0 && query && !db.done ? (
        <Card padded={false} className="divide-y divide-[var(--border-card)] overflow-hidden">
          {[0, 1, 2].map(i => (
            <div key={i} className="space-y-2 px-5 py-4"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-3 w-1/2" /></div>
          ))}
        </Card>
      ) : shown === 0 ? (
        <EmptyState
          icon={<svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75"><circle cx="11" cy="11" r="7" /><path strokeLinecap="round" d="m20 20-3.5-3.5" /></svg>}
          title={query ? `No enquiry matches “${searchQuery.trim()}”` : "Nothing pending in this view"}
          description={query ? "Searched every enquiry in the database." : "Clear a filter, or search by EST No., enquiry no. or client to find any enquiry."}
        />
      ) : (
        <div className="space-y-3">
          <Card padded={false} className="divide-y divide-[var(--border-card)] overflow-hidden">
            {visibleEnquiries.map(enq => (
              <EnquiryRowItem
                key={enq.id}
                enq={enq}
                agent={agents.find(a => a.id === enq.assignedAgentId)}
                hideIdentity={redacted}
                queries={queryStatus?.get(enq.id)}
                onViewDetail={onViewDetail}
              />
            ))}
          </Card>
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-caption font-medium text-[var(--text-secondary)]">Showing {(pageClamped - 1) * pageSize + 1}–{Math.min(pageClamped * pageSize, shown)} of {shown}</span>
              <div className="flex items-center gap-2">
                <Button size="sm" disabled={pageClamped <= 1} onClick={() => setPage(pageClamped - 1)}>‹ Previous</Button>
                <span className="text-caption font-semibold text-[var(--text-primary)] tabular-nums">{pageClamped} / {totalPages}</span>
                <Button size="sm" disabled={pageClamped >= totalPages} onClick={() => setPage(pageClamped + 1)}>Next ›</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
