"use client";

import { useState } from "react";
import { Button, ErrorState, Pager, Skeleton } from "@/components/ui";
import { useRecorded } from "@/ops/useOps";
import { when } from "./shared";

export function RecordedEvents() {
  const query = useRecorded();
  const [draft, setDraft] = useState("");
  const data = query.data;
  return <section className="space-y-3" aria-label="All recorded events">
    <p className="text-xs text-[var(--text-secondary)]">
      Newest first. One action can produce a business event and several row changes.
      Reads show the route template. Database changes may have no known actor.
    </p>
    <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); query.search(draft.trim(), query.kind); }}>
      <input className="flex-1 min-w-40 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-3 text-sm"
        aria-label="Search all events" placeholder="Event, table, route or record ID" value={draft}
        onChange={e => setDraft(e.target.value)} />
      <select aria-label="Event source" value={query.kind} onChange={e => query.search(draft.trim(), e.target.value)}
        className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 text-xs">
        <option value="">All sources</option><option value="business">Business and legacy</option>
        <option value="database">Database activity</option><option value="api-access">API reads</option>
      </select>
      <Button type="submit">Search</Button>
      <Button onClick={() => { setDraft(""); query.search("", ""); }}>Reset</Button>
    </form>
    {query.error ? <ErrorState message="Could not load the event history." onRetry={query.refresh} /> :
      !data ? <Skeleton className="h-24 w-full" /> : <>
        {data.triggers === 0 || data.triggers % 3 !== 0 ? (
          <p role="status" className="text-xs font-semibold text-[var(--color-danger)]">
            Database capture is missing or incomplete. Check the migration report before relying on this history.
          </p>
        ) : <p className="text-xs text-[var(--text-secondary)]">{data.triggers} database capture triggers installed</p>}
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
        <Pager page={data.page} limit={data.limit} total={data.total} totalPages={data.totalPages}
          onPage={query.setPage} noun="events" />
      </>}
  </section>;
}
