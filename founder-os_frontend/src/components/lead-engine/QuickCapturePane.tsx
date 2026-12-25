"use client";

import { useCallback, useEffect, useState } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { Button, EmptyState, ErrorState, Pager, SkeletonCard, TabBar } from "@/components/ui";
import type { CaptureCounts, CaptureLead, CaptureStage } from "@/lead-engine/types";
import { LEAD_EVENTS, fetchCaptureLeads } from "@/lead-engine/api";
import LeadRow from "./LeadRow";
import NewLeadModal from "./NewLeadModal";
import UnqualifyDialog from "./UnqualifyDialog";
import LinkEnquiryModal from "./LinkEnquiryModal";

// Quick Capture — the Lead Engine starting point. A raw lead enters here
// (manual entry or the unstructured intake text), links to an Enquiry
// (→ Qualified) or is marked Unqualified with a mandatory remark (terminal).
// Only three stages exist: New · Qualified · Unqualified.
type Filter = "all" | CaptureStage;

export default function QuickCapturePane({ counts, onRefreshCounts, onCreateEnquiry, onOpenEnquiry }: {
  counts: CaptureCounts | null;
  onRefreshCounts: () => void;
  onCreateEnquiry: (lead: CaptureLead) => void;
  onOpenEnquiry: (enquiryId: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [showNew, setShowNew] = useState(false);
  const [editing, setEditing] = useState<CaptureLead | null>(null);
  const [unqualifying, setUnqualifying] = useState<CaptureLead | null>(null);
  const [linking, setLinking] = useState<CaptureLead | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const list = useLiveQuery(
    useCallback(() => fetchCaptureLeads({ stage: filter, q: q.trim() || undefined, page, limit: 50 }), [filter, q, page]),
    { events: LEAD_EVENTS, deps: [filter, q, page] },
  );
  const refresh = useCallback(() => { list.refresh(); onRefreshCounts(); }, [list, onRefreshCounts]);

  const leads = list.data?.leads ?? [];
  const totalPages = list.data?.totalPages ?? 1;
  const hasNew = leads.some((l) => l.stage === "new");

  // One shared 1-second ticker for every visible New row (no per-row timers).
  useEffect(() => {
    if (!hasNew) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasNew]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <TabBar<Filter>
          size="sm"
          variant="segmented"
          ariaLabel="Lead stage"
          items={[
            { key: "all", label: "All", count: counts?.all },
            {
              key: "new",
              label: "New",
              count: counts?.new,
              tone: "danger",
              title: "New leads not yet created into an enquiry or marked unqualified",
            },
            { key: "qualified", label: "Qualified", count: counts?.qualified },
            { key: "unqualified", label: "Unqualified", count: counts?.unqualified },
          ]}
          active={filter}
          onChange={(f) => { setFilter(f); setPage(1); }}
          className="w-fit"
        />
        <span className="flex-1" />
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1); }}
          placeholder="Search lead no., company, contact, phone…"
          className="w-64 max-w-full rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--color-brand-indigo)]"
        />
        <Button size="sm" variant="primary" onClick={() => setShowNew(true)}>+ New lead</Button>
      </div>

      {list.error && !list.data ? (
        <ErrorState message="Could not load leads." onRetry={list.refresh} />
      ) : list.loading && !list.data ? (
        <SkeletonCard />
      ) : leads.length === 0 ? (
        <EmptyState
          title={filter === "new" ? "No new leads" : "No leads here"}
          description={filter === "new" ? "Capture the next raw lead with + New lead." : "Leads appear here once captured — every enquiry also lands one automatically."}
        />
      ) : (
        <div className="space-y-2">
          {leads.map((l) => (
            <LeadRow
              key={l.id}
              lead={l}
              nowMs={nowMs}
              onCreateEnquiry={onCreateEnquiry}
              onLink={setLinking}
              onEdit={setEditing}
              onUnqualify={setUnqualifying}
              onOpenEnquiry={onOpenEnquiry}
            />
          ))}
          <Pager page={list.data?.page ?? 1} limit={list.data?.limit ?? 50} total={list.data?.total ?? 0}
            totalPages={totalPages} onPage={setPage} noun="leads" />
        </div>
      )}

      {showNew ? <NewLeadModal onClose={() => setShowNew(false)} onSaved={refresh} /> : null}
      {editing ? <NewLeadModal lead={editing} onClose={() => setEditing(null)} onSaved={refresh} /> : null}
      {unqualifying ? <UnqualifyDialog lead={unqualifying} onClose={() => setUnqualifying(null)} onSaved={refresh} /> : null}
      {linking ? (
        <LinkEnquiryModal lead={linking} onClose={() => setLinking(null)}
          onSaved={(enquiryId) => { refresh(); onOpenEnquiry(enquiryId); }} />
      ) : null}
    </div>
  );
}
