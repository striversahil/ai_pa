"use client";

import { useState } from "react";
import { Button, ErrorState, Skeleton } from "@/components/ui";
import { useRecorded, useRecordedStats } from "@/ops/useOps";
import { when } from "./shared";

function Snapshot({ q, kind, head }: { q: string; kind: string; head: number }) {
  const { data, error, refresh } = useRecordedStats(q, kind, head);
  if (error) return <ErrorState message="Could not check event totals." onRetry={refresh} />;
  if (!data) return <Skeleton className="h-5 w-full" />;
  return <p role="status" className="text-xs">
    {data.total.toLocaleString()} matching events through #{data.head}. {data.triggers} capture triggers installed.
    {(!data.triggers || data.triggers % 3 !== 0) && " Check the migration report for missing triggers."}
  </p>;
}

export function RecordedEvents() {
  const [snapshot, setSnapshot] = useState<number | null>(null);
  const query = useRecorded();
  const [draft, setDraft] = useState("");
  const data = query.data;
  const search = (q: string, kind: string) => {
    setSnapshot(null);
    query.search(q, kind);
  };
  return <section className="space-y-3" aria-label="All recorded events">
    <p className="text-xs text-[var(--text-secondary)]">
      Newest first. One action can produce a business event and several row changes.
      Reads show the route template. Database changes may have no known actor.
    </p>
    <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); search(draft.trim(), query.kind); }}>
      <input className="flex-1 min-w-40 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-3 text-sm"
        aria-label="Search all events" placeholder="Event, table, route or record ID" value={draft}
        onChange={e => setDraft(e.target.value)} />
      <select aria-label="Event source" value={query.kind} onChange={e => search(draft.trim(), e.target.value)}
        className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 text-xs">
        <option value="">All sources</option><option value="business">Business and legacy</option>
        <option value="database">Database activity</option><option value="api-access">API reads</option>
      </select>
      <Button type="submit">Search</Button>
      <Button onClick={() => { setDraft(""); search("", ""); }}>Reset</Button>
    </form>
    {query.error ? <ErrorState message="Could not load the event history." onRetry={query.refresh} /> :
      !data ? <Skeleton className="h-24 w-full" /> : <>
        <Button disabled={query.loading} onClick={() => setSnapshot(snapshot === null ? data.head : null)}>
          {snapshot === null ? "Check total and capture status" : "Hide snapshot"}
        </Button>
        {snapshot !== null && <Snapshot q={query.q} kind={query.kind} head={snapshot} />}
        {!data.rows.length && <p className="text-sm">No recorded events match this selection.</p>}
        <ol className="divide-y divide-[var(--border-card)]">
          {data.rows.map(row => <li key={row.id} className="py-3 space-y-1 text-xs break-words">
            <div className="flex flex-wrap gap-2 items-baseline">
              <span className="tabular-nums text-[var(--text-tertiary)]">#{row.sequence}</span>
              <strong>{row.eventType}</strong><span>{row.entityType}</span>
              <span className="font-mono break-all">{row.entityId}</span>
              <time dateTime={row.createdAt} title={row.createdAt} className="ml-auto">{when(row.createdAt)}</time>
            </div>
            {row.fields && <div className="text-[var(--text-secondary)]">Changed fields · {row.fields}</div>}
            <div className="text-[var(--text-secondary)] break-all">
              {row.domain} · {row.source || "Legacy"} · {row.actorId || "Actor unknown"} · {row.id}
            </div>
          </li>)}
        </ol>
        <nav aria-label="Event history" className="flex items-center gap-3 text-xs">
          <Button disabled={query.loading || query.page === 1} onClick={query.newer}>Newer</Button>
          <span>Page {query.page}</span>
          <Button disabled={query.loading || !data.next} onClick={query.older}>Older</Button>
        </nav>
      </>}
  </section>;
}
