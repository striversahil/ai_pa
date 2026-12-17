import React, { useState, useMemo, useEffect } from "react";
import { Agent, Enquiry } from "../types";
import FilterControls from "./FilterControls";
import EnquiryRowItem from "./EnquiryRowItem";
import { Button, Card, EmptyState, Skeleton, TabBar } from "./ui";
import { enquiryRateState } from "@/enquiry/rate-state";
import { useEnquirySearch } from "@/hooks/useEnquirySearch";
import { filterLeadRows, leadFilterCounts, type LeadFilter } from "@/enquiry/lead-filter";
import type { EnquiryQueryStatus } from "@/enquiry-threads/query-status";

/** Quotation created (local quote, or a legacy sent estimate) and not under
 *  revision — the SAME `sent` the row's status chip reads (2026-12-17: the
 *  stage filter no longer depends on a Zoho "marked as sent"). */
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

// Sales Lead Engine list (2026-12-17). The store holds every PENDING enquiry
// (no quotation yet, or under revision) plus the newest quoted ones. There is
// no day navigator: anything else — older quotes, won, lost — is found with
// the search box, which matches loaded rows instantly and searches the whole
// database in the background (same contract as Management Review).
export default function EnquiryList({
  enquiries, agents, redacted = false, queueToggle, queryStatus, extraRows,
  onViewDetail, onOpenCreate, onImportCSV, fileInputRef,
}: EnquiryListProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [agentFilter, setAgentFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  // Lead Engine horizontal lenses (founder ask 2026-12-17). All is the default.
  const [leadFilter, setLeadFilter] = useState<LeadFilter>("all");
  const [queueOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const query = searchQuery.trim().toLowerCase();
  const db = useEnquirySearch(searchQuery);

  const agentNameById = useMemo(() => new Map(agents.map(a => [a.id, (a.name || "").toLowerCase()])), [agents]);
  const hasOpenQuery = (e: Enquiry) => (queryStatus?.get(e.id)?.open ?? 0) > 0;
  // Open queries per enquiry — the Queries lens + its badge.
  const openByEnquiry = useMemo(() => {
    const m = new Map<string, number>();
    queryStatus?.forEach((v, id) => { if (v.open > 0) m.set(id, v.open); });
    return m;
  }, [queryStatus]);

  // Search mode: every stage, loaded matches first (instant), then the
  // database's matches merged in without duplicates.
  const searchRows = useMemo(() => {
    if (!query) return [];
    const local = enquiries.filter(e => matchesSearch(e, query, agentNameById.get(e.assignedAgentId) ?? ""));
    const seen = new Set(local.map(e => e.id));
    return [...local, ...db.rows.filter(e => !seen.has(e.id))];
  }, [query, enquiries, db.rows, agentNameById]);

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

  useEffect(() => { setPage(1); }, [leadFilter, searchQuery, agentFilter, sourceFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredEnquiries.length / pageSize));
  const pageClamped = Math.min(page, totalPages);
  const visibleEnquiries = filteredEnquiries.slice((pageClamped - 1) * pageSize, pageClamped * pageSize);
  const shown = filteredEnquiries.length;
  const searchingDb = !!query && query.length >= 2 && db.searching;
  const leadNote: Record<LeadFilter, string> = { all: " pending", fixspec: " · fix spec", ratesready: " · rates ready", queries: " · queries" };
  const viewNote = query
    ? ` matching “${searchQuery.trim()}”${db.capped ? " · top 50 from the database" : ""}`
    : leadNote[leadFilter];

  return (
    <div className="space-y-4 animate-fade-in">
      <input type="file" ref={fileInputRef} onChange={onImportCSV} accept=".csv" className="hidden" />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-section tracking-tight text-[var(--text-primary)]">Lead enquiries</h2>
          <p className="mt-0.5 text-caption text-[var(--text-secondary)]">Every enquiry still waiting for a quotation, plus any under revision. Search to find any other enquiry.</p>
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
            hideAgentFilter={redacted || !!query}
            sourceFilter={sourceFilter}
            setSourceFilter={redacted || query ? undefined : setSourceFilter}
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
            { key: "all", label: "All", count: counts.all, title: "Every pending enquiry" },
            { key: "fixspec", label: "Fix Spec", count: counts.fixspec, tone: "danger", title: "Items Sales must fix before they can be priced" },
            { key: "ratesready", label: "Rates Ready", count: counts.ratesready, title: "Every line priced — Create quotation is available" },
            { key: "queries", label: "Queries", count: counts.queries, title: "Open queries still waiting to be resolved" },
          ]}
          active={leadFilter}
          onChange={(k) => { setLeadFilter(k); setPage(1); }}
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
