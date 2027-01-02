"use client";
import { Pager } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import { path } from '@/integrations/workflows';
import type { RecordChoice } from '@/integrations/useWorkflowPreview';
import { inputClass } from './gateway-ui';

export function WorkflowRecordPicker({ source, choose }: { source: string; choose: (row: RecordChoice) => void }) {
  const query = usePagedQuery<{ id: string; label: string }>(path, { events: [], filters: { kind: 'records', source } });
  return <div className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-2">
    <input aria-label="Find CRM record" className={inputClass} placeholder="Search name, number or ID" value={query.q} onChange={(event) => query.setQ(event.target.value)} />
    <div className="max-h-44 overflow-auto">
      {query.error ? <p role="alert">{String(query.error)}</p> : query.loading ? 'Loading…' : !query.total ? 'No matching records' : query.rows.map((row) =>
        <button type="button" key={row.id} className="block w-full truncate rounded p-1.5 text-left hover:bg-indigo-500/10" title={row.id}
          onClick={() => choose({ ...row, source })}>{row.label || row.id}</button>)}
    </div>
    {query.totalPages > 1 && <Pager page={query.page} limit={query.limit} total={query.total} totalPages={query.totalPages} onPage={query.setPage} noun="records" />}
  </div>;
}
