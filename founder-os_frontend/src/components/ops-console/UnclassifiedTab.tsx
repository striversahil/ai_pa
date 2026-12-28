"use client";

// components/ops-console/UnclassifiedTab.tsx — the grouped "needs a decision"
// queue (§12.1). One row per (eventType, entityType) with a real server COUNT —
// never a firehose of raw rows. Each group expands to the full envelope preview,
// the field-presence strip and the changed-field expansion, so the admin can see
// the shape a condition must key on BEFORE classifying it.
import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Inbox, Search } from "lucide-react";
import { Button, EmptyState, ErrorState, Pager, Skeleton } from "@/components/ui";
import { RecordedEvents } from "./RecordedEvents";
import { useUnclassified } from "@/ops/useOps";
import type { ClassifyTarget, UnclassifiedGroup } from "@/ops/types";
import { ChangedChips, CountBadge, FieldStrip, PreviewBlock, when } from "./shared";

function GroupCard({ group, onClassify }: { group: UnclassifiedGroup; onClassify: (t: ClassifyTarget) => void }) {
  const [open, setOpen] = useState(false);
  const key = `${group.eventType}|${group.entityType}`;
  const target: ClassifyTarget = {
    eventType: group.eventType,
    entityType: group.entityType,
    count: group.count,
    preview: group.preview,
    fields: group.fields,
    changed: group.changed,
  };
  return (
    <li className="rounded-[var(--radius-card)] border border-[var(--border-card)] bg-[var(--bg-card)]">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${key}`}
          className="inline-flex items-center gap-1.5 text-left text-label font-semibold text-[var(--text-primary)]"
        >
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span className="font-mono text-[12px]">{group.eventType || "(no event type)"}</span>
          <span className="text-[var(--text-tertiary)]">·</span>
          <span className="text-[11px] font-normal text-[var(--text-secondary)]">{group.entityType || "—"}</span>
        </button>
        <CountBadge count={group.count} />
        <span className="text-[11px] text-[var(--text-tertiary)]">last {when(group.lastSeenAt)}</span>
        <span className="flex-1" />
        <Button size="sm" onClick={() => onClassify(target)}>Classify</Button>
      </div>
      {open ? (
        <div className="space-y-2 border-t border-[var(--border-card)] px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-tertiary)]">
            <span>first seen {when(group.firstSeenAt)}</span>
            {group.preview.entityId ? <span>entity {String(group.preview.entityId)}</span> : null}
            {group.preview.domain ? <span>domain {String(group.preview.domain)}</span> : null}
          </div>
          <PreviewBlock preview={group.preview} />
          <div className="space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">field presence</p>
            <FieldStrip fields={group.fields} />
          </div>
          <ChangedChips changed={group.changed} />
        </div>
      ) : null}
    </li>
  );
}

export function UnclassifiedTab(props: { onClassify: (t: ClassifyTarget) => void }) {
  const [all, setAll] = useState(true);
  return <div className="space-y-3">
    <div className="flex gap-2" role="group" aria-label="Event view">
      <Button aria-pressed={all} variant={all ? "primary" : "secondary"} onClick={() => setAll(true)}>All recorded events</Button>
      <Button aria-pressed={!all} variant={all ? "secondary" : "primary"} onClick={() => setAll(false)}>Needs a decision</Button>
    </div>
    {all ? <RecordedEvents /> : <DecisionQueue {...props} />}
  </div>;
}

function DecisionQueue({ onClassify }: { onClassify: (t: ClassifyTarget) => void }) {
  const [sort, setSort] = useState<"count" | "recent">("count");
  const [q, setQ] = useState("");
  const query = useUnclassified(sort);
  const groups = query.data?.groups ?? [];
  const totals = query.data?.totals ?? { rows: 0, groups: 0 };
  const noun = useMemo(() => (totals.groups === 1 ? "event type" : "event types"), [totals.groups]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-label font-semibold text-[var(--text-primary)]">
          Unclassified events
        </span>
        <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">
          {totals.groups.toLocaleString("en-IN")} {noun} · {totals.rows.toLocaleString("en-IN")} rows
        </span>
        <span className="flex-1" />
        <div className="flex items-center gap-1 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2">
          <Search size={12} className="text-[var(--text-tertiary)]" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              query.search(e.target.value);
            }}
            placeholder="Search event or entity…"
            className="w-44 bg-transparent py-1.5 text-[11px] text-[var(--text-primary)] outline-none"
          />
        </div>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value === "recent" ? "recent" : "count")}
          className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] outline-none"
          aria-label="Sort groups"
        >
          <option value="count">Most rows</option>
          <option value="recent">Most recent</option>
        </select>
      </div>

      {query.loading && !query.data ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : query.error ? (
        <ErrorState message="Could not load the unclassified queue." onRetry={query.refresh} />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<Inbox size={22} />}
          title="Nothing is waiting for a decision"
          description="Every triage-eligible event a rule did not match would appear here, grouped by event type. This queue is empty — that is the goal."
        />
      ) : (
        <ul className="space-y-2">
          {groups.map((g) => (
            <GroupCard key={`${g.eventType}|${g.entityType}`} group={g} onClassify={onClassify} />
          ))}
        </ul>
      )}

      {query.data ? (
        <Pager
          page={query.data.page}
          limit={query.data.limit}
          total={query.data.total}
          totalPages={query.data.totalPages}
          onPage={query.setPage}
          noun={noun}
        />
      ) : null}
    </div>
  );
}