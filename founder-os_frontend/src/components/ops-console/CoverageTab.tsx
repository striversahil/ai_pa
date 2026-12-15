"use client";

// components/ops-console/CoverageTab.tsx — the coverage ledger + the honest KPI.
//
// The metric is §12.5's: "% of triage-eligible event types with a decision" — a
// dashboard, not a promise that every raw row was classified. The queue's own
// numbers sit beside it so "covered" and "still waiting" are read together.
import React, { useState } from "react";
import { AlertTriangle, Inbox, Layers, Search, ShieldCheck } from "lucide-react";
import { EmptyState, ErrorState, KpiCard, Pager, Skeleton } from "@/components/ui";
import { useCoverage } from "@/ops/useOps";
import { DecisionBadge, when } from "./shared";

export function CoverageTab() {
  const [q, setQ] = useState("");
  const query = useCoverage();
  const data = query.data;
  const kpi = data?.kpi;

  if (query.loading && !data) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 w-full" />)}
      </div>
    );
  }
  if (query.error) return <ErrorState message="Could not load the coverage ledger." onRetry={query.refresh} />;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard title="Coverage" value={`${kpi?.coveragePercent ?? 0}%`} icon={<ShieldCheck size={18} />} accent="success"
          hint={`${kpi?.coveredTypes ?? 0} of ${kpi?.eligibleTypes ?? 0} triage-eligible event types have a decision`} />
        <KpiCard title="Uncovered types" value={kpi?.uncoveredTypes ?? 0} icon={<AlertTriangle size={18} />} accent="warning"
          hint="Eligible event types with no rule yet — the shrinking debt" />
        <KpiCard title="Queued rows" value={kpi?.queued.rows ?? 0} icon={<Inbox size={18} />} accent="danger"
          hint="Rows no rule matched, waiting for a decision" />
        <KpiCard title="Queued groups" value={kpi?.queued.groups ?? 0} icon={<Layers size={18} />} accent="info"
          hint="Decisions needed (one per event type + entity type)" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-label font-semibold text-[var(--text-primary)]">Coverage ledger</span>
        <span className="text-[11px] text-[var(--text-tertiary)]">one row per (eventType, condition) decision</span>
        <span className="flex-1" />
        <div className="flex items-center gap-1 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2">
          <Search size={12} className="text-[var(--text-tertiary)]" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              query.search(e.target.value);
            }}
            placeholder="Search event type or rule…"
            className="w-44 bg-transparent py-1.5 text-[11px] text-[var(--text-primary)] outline-none"
          />
        </div>
      </div>

      {(data?.rows.length ?? 0) === 0 ? (
        <EmptyState icon={<ShieldCheck size={22} />} title="No coverage decisions yet"
          description="Classify an unclassified group and its decision lands here — and applies to every future matching row." />
      ) : (
        <div className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border-card)]">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-[var(--surface-sunken)] text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">
              <tr>
                <th className="px-3 py-2 font-semibold">Event type</th>
                <th className="px-3 py-2 font-semibold">Decision</th>
                <th className="px-3 py-2 font-semibold">Rule</th>
                <th className="px-3 py-2 font-semibold">Priority</th>
                <th className="px-3 py-2 font-semibold">Updated</th>
              </tr>
            </thead>
            <tbody>
              {(data?.rows ?? []).map((r) => (
                <tr key={`${r.eventType}|${r.conditionHash}`} className="border-t border-[var(--border-card)]">
                  <td className="px-3 py-2 font-mono text-[11px] text-[var(--text-primary)]">
                    {r.eventType}
                    {r.conditionHash ? <span className="ml-1 text-[10px] text-[var(--text-tertiary)]">#{r.conditionHash.slice(0, 8)}</span> : <span className="ml-1 text-[10px] text-[var(--text-tertiary)]">whole type</span>}
                  </td>
                  <td className="px-3 py-2"><DecisionBadge decision={r.decision} /></td>
                  <td className="px-3 py-2 text-[var(--text-secondary)]">
                    {r.ruleName || "—"}{r.ruleVersion ? <span className="text-[var(--text-tertiary)]"> v{r.ruleVersion}</span> : null}
                    {r.ruleEnabled ? null : <span className="ml-1 text-[10px] text-[var(--color-warning)]">retired</span>}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-[var(--text-secondary)]">{r.priority}</td>
                  <td className="px-3 py-2 text-[var(--text-tertiary)]">{when(r.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data ? (
        <Pager page={data.page} limit={data.limit} total={data.total} totalPages={data.totalPages} onPage={query.setPage} noun="decisions" />
      ) : null}
    </div>
  );
}