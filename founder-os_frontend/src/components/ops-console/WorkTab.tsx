"use client";

// components/ops-console/WorkTab.tsx — "Open tasks & escalations" (§12.3).
//
// The management view of live work: the same `core_action` rows the per-person
// queues serve, read unscoped because the console is `requireAdminScope`, plus
// the "Needs assignment" list — events whose recipient resolved to no login
// (§8.3, P3-6) — so nothing is silently dropped.
import React from "react";
import { AlertTriangle, ClipboardList, Search } from "lucide-react";
import { Badge, EmptyState, ErrorState, Pager, Skeleton } from "@/components/ui";
import { TaskStatusBadge } from "@/components/work/TaskStatusBadge";
import { timeLeft } from "@/work/format";
import { useOpsWork } from "@/ops/useOps";
import type { OpsWorkRow } from "@/ops/types";
import { when } from "./shared";

function entityOf(row: OpsWorkRow): string | null {
  if (!row.entityType && !row.entityId) return null;
  return [row.entityType, row.entityId].filter(Boolean).join(" · ");
}

function WorkRow({ row }: { row: OpsWorkRow }) {
  const due = timeLeft(row.dueAt);
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-[var(--radius-card)] border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-label font-semibold text-[var(--text-primary)]" title={row.title}>
          {row.title || "(untitled task)"}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[var(--text-tertiary)]">
          <span className="font-mono" title={row.id}>{row.id.slice(0, 8)}</span>
          {entityOf(row) ? <span className="truncate">{entityOf(row)}</span> : null}
          <span>{row.assigneeName || row.assigneeId || "unassigned"}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <TaskStatusBadge status={row.status} />
        {row.priority && row.priority !== "MEDIUM" ? <Badge tone="neutral">{row.priority}</Badge> : null}
        {due ? (
          <span className={`text-[10px] font-semibold tabular-nums ${due.overdue ? "text-[var(--color-danger)]" : "text-[var(--text-tertiary)]"}`}>
            {due.text}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function NeedsAssignment({ rows }: { rows: { id: string; entityType: string; entityId: string; reason: string; at: string }[] }) {
  return (
    <section className="rounded-[var(--radius-card)] border border-[var(--border-card)] bg-[var(--bg-card)]">
      <header className="flex items-center gap-2 border-b border-[var(--border-card)] px-3 py-2">
        <AlertTriangle size={14} className="text-[var(--color-warning)]" />
        <h3 className="text-label font-semibold text-[var(--text-primary)]">Needs assignment</h3>
        <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">{rows.length}</span>
      </header>
      {rows.length === 0 ? (
        <p className="px-3 py-3 text-[11px] text-[var(--text-tertiary)]">
          No event has resolved to a recipient without a login. Anything that does will be listed here instead of being dropped.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border-card)]">
          {rows.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[11px]">
              <span className="font-mono text-[var(--text-secondary)]">{[e.entityType, e.entityId].filter(Boolean).join(" · ") || "—"}</span>
              <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]" title={e.reason}>{e.reason || "no recipient"}</span>
              <span className="shrink-0 text-[10px] text-[var(--text-tertiary)]">{when(e.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function WorkTab() {
  const query = useOpsWork();
  const rows = query.data?.rows ?? [];
  const exceptions = query.data?.exceptions ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-label font-semibold text-[var(--text-primary)]">Open tasks</span>
        <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">{query.data?.total ?? 0} live</span>
        <span className="flex-1" />
        <div className="flex items-center gap-1 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2">
          <Search size={12} className="text-[var(--text-tertiary)]" />
          <input
            value={query.q}
            onChange={(e) => query.search(e.target.value)}
            placeholder="Search task or assignee…"
            className="w-44 bg-transparent py-1.5 text-[11px] text-[var(--text-primary)] outline-none"
          />
        </div>
      </div>

      <NeedsAssignment rows={exceptions} />

      {query.loading && !query.data ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : query.error ? (
        <ErrorState message="Could not load the work queue." onRetry={query.refresh} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={22} />}
          title="No open tasks"
          description="Tasks opened by a cover rule or the estimate follow-up projector appear here for management oversight."
        />
      ) : (
        <ul className="space-y-2">{rows.map((row) => <WorkRow key={row.id} row={row} />)}</ul>
      )}

      {query.data ? (
        <Pager page={query.data.page} limit={query.data.limit} total={query.data.total} totalPages={query.data.totalPages} onPage={query.setPage} noun="tasks" />
      ) : null}
    </div>
  );
}