"use client";
import { useState } from 'react';
import { Badge, Pager } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import { fmtIstDateTime as ist } from '@/lib/format';
import { path, type ListRow } from '@/integrations/workflows';
import { recordName } from '@/integrations/workflow-triggers';
import { WorkflowExecutionView } from './WorkflowExecution';

/** The Executions tab of one workflow. Covers the canvas, which keeps its place underneath. */
export function WorkflowRuns({ id }: { id?: string }) {
  const query = usePagedQuery<ListRow>(path, { events: ['integrations'], filters: { kind: 'runs', workflow: id || 'unsaved' } });
  const [inspect, view] = useState<ListRow>();
  return <div data-testid="workflow-runs" className="absolute inset-0 z-20 overflow-auto bg-[var(--bg-input)] p-4">
    <div className="mx-auto max-w-3xl space-y-2">
      <div className="flex items-center gap-2"><h2 className="text-base font-bold">Executions</h2><span className="opacity-60">{query.total} run{query.total === 1 ? '' : 's'}</span>
        <button type="button" className="ml-auto text-indigo-500" onClick={query.refresh}>Refresh{query.changes ? ` (${query.changes})` : ''}</button></div>
      {!!query.error && <p role="alert" className="text-rose-500">{String(query.error)}</p>}
      {!query.total && !query.error && <div className="p-10 text-center"><strong className="block text-sm">{query.loading ? 'Loading…' : 'Nothing here yet'}</strong>
        {!query.loading && <p className="mt-1 opacity-60">Runs appear after you publish this workflow and it starts. Tests are not listed.</p>}</div>}
      {query.rows.map(row => <button type="button" key={row.id} onClick={() => view(row)}
        className="flex w-full items-center gap-3 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3 text-left hover:bg-indigo-500/5">
        <Badge tone={row.state === 'complete' ? 'success' : ['held', 'uncertain'].includes(row.state) ? 'danger' : 'neutral'}>{row.state}</Badge>
        <span className="min-w-0 flex-1"><strong className="block truncate">{recordName(row.ref)}</strong><span className="block truncate opacity-70">{row.reason || `Version ${row.revision}`}</span></span>
        <span className="opacity-70">{ist(row.started || row.stamp)} IST</span></button>)}
      {query.totalPages > 1 && <Pager page={query.page} limit={query.limit} total={query.total} totalPages={query.totalPages} onPage={query.setPage} noun="runs" />}
    </div>
    {inspect && <WorkflowExecutionView row={inspect} close={() => view(undefined)} />}
  </div>;
}
