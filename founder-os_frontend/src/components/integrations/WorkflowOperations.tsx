"use client";
import { useCallback, useState } from 'react';
import { Activity, AlertTriangle, RefreshCw } from 'lucide-react';
import { Badge, Button, Pager, TabBar } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import { useLiveQuery } from '@/hooks/useLiveData';
import { fmtIstDateTime as ist } from '@/lib/format';
import { command, getHealth, getLibrary, path, type DeliveryReview, type Intervention } from '@/integrations/workflows';
import { inputClass, selectClass } from './gateway-ui';

const n = (value: unknown) => Number(value || 0);
const options = (items: string[]) => items.map(k => <option key={k} value={k}>{k}</option>);

function Kpi({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: 'danger' | 'warning' }) {
  return <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
    <div className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{label}</div>
    <div className={`mt-1 text-xl font-extrabold ${tone === 'danger' ? 'text-rose-500' : tone === 'warning' ? 'text-amber-600' : 'text-[var(--text-primary)]'}`}>{value}</div>
    {hint && <div className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">{hint}</div>}
  </div>;
}

function Interventions() {
  const [closed, setClosed] = useState(false);
  const q = usePagedQuery<Intervention>(path, { events: ['integrations'], filters: { kind: 'interventions', closed: closed ? '1' : '' } });
  const lib = useLiveQuery(getLibrary, { events: [], deps: [] });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [employees, setEmployees] = useState<Record<string, string>>({});
  const [busy, lock] = useState(''), [error, warn] = useState('');
  async function act(row: Intervention, assign: boolean) {
    const note = (notes[row.id] || '').trim();
    if (note.length < 4) { warn('Record the corrective action (at least 4 characters)'); return; }
    const employee = employees[row.id] || '';
    if (assign && !employee) { warn('Choose an active employee to assign'); return; }
    lock(row.id); warn('');
    try {
      await command('intervene', { id: row.id, updated: row.updated, note, ...(assign ? { employee } : {}) });
      q.refresh();
    } catch (e) { warn(e instanceof Error ? e.message : 'Could not update intervention'); }
    finally { lock(''); }
  }
  return <div className="space-y-3">
    <header className="flex flex-wrap items-center gap-2">
      <strong className="mr-auto">Management interventions · {q.total}</strong>
      <label className="flex items-center gap-2"><input type="checkbox" checked={closed} onChange={e => { setClosed(e.target.checked); q.setPage(1); }} /> Show resolved</label>
      <input className={`${inputClass} max-w-60`} placeholder="Search task, assignee, clock or workflow" value={q.q} onChange={e => q.setQ(e.target.value)} />
      <Button size="sm" variant="secondary" onClick={q.refresh}>Refresh{q.changes ? ` (${q.changes})` : ''}</Button>
    </header>
    {!!(error || q.error) && <p role="alert" className="text-rose-500">{String(error || q.error)}</p>}
    {q.loading && !q.rows.length ? <p>Loading interventions…</p> : !q.rows.length && <p className="rounded-xl border border-[var(--border-card)] p-4 opacity-70">{closed ? 'No resolved interventions.' : 'No open interventions.'}</p>}
    {q.rows.map(row => <article key={row.id} className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto">{row.clock} · stage {row.stage} · task {row.taskId}</strong>
        <Badge tone={row.resolved ? 'success' : row.clock === 'acknowledgement' ? 'warning' : 'danger'}>{row.resolved ? 'Resolved' : row.clock}</Badge>
      </div>
      <p className="opacity-75">{row.name || 'Workflow'} · original owner {row.originalOwner || '—'} · assignee {row.assignee || '—'} · due {row.due ? ist(row.due) : '—'} IST</p>
      {row.resolved ? <p className="whitespace-pre-wrap rounded-lg bg-[var(--bg-input)] p-2"><b>Resolution:</b> {row.resolution || '—'} · {ist(row.resolved)} IST</p> :
        <div className="space-y-2 rounded-lg bg-[var(--bg-input)] p-2">
          <textarea rows={2} className={inputClass} placeholder="Corrective action or resolution note" value={notes[row.id] || ''} onChange={e => setNotes({ ...notes, [row.id]: e.target.value })} />
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Assign intervention" className={`${selectClass} max-w-52`} value={employees[row.id] || ''} onChange={e => setEmployees({ ...employees, [row.id]: e.target.value })}>
              <option value="">Keep current assignee</option>{(lib.data?.employees || []).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <Button size="sm" variant="secondary" disabled={busy === row.id || !employees[row.id]} onClick={() => void act(row, true)}>Assign</Button>
            <Button size="sm" disabled={busy === row.id} onClick={() => void act(row, false)}>Resolve</Button>
          </div>
        </div>}
    </article>)}
    {!!q.total && <Pager page={q.page} limit={q.limit} total={q.total} totalPages={q.totalPages} onPage={q.setPage} noun="interventions" />}
  </div>;
}

function Deliveries() {
  const q = usePagedQuery<DeliveryReview>(path, { events: ['integrations'], filters: { kind: 'deliveries' } });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [proofs, setProofs] = useState<Record<string, string>>({});
  const [busy, lock] = useState(''), [error, warn] = useState('');
  async function reconcile(row: DeliveryReview) {
    const note = (notes[row.id] || '').trim(), notificationId = (proofs[row.id] || '').trim();
    if (note.length < 4) { warn('Describe how the existing notification was verified'); return; }
    if (!notificationId) { warn('Enter the matching notification ID'); return; }
    lock(row.id); warn('');
    try { await command('reconcile', { id: row.id, note, notificationId }); q.refresh(); }
    catch (e) { warn(e instanceof Error ? e.message : 'Could not reconcile delivery'); }
    finally { lock(''); }
  }
  return <div className="space-y-3">
    <header className="flex flex-wrap items-center gap-2">
      <strong className="mr-auto">Unconfirmed deliveries · {q.total}</strong>
      <input className={`${inputClass} max-w-60`} placeholder="Search token or receipt" value={q.q} onChange={e => q.setQ(e.target.value)} />
      <Button size="sm" variant="secondary" onClick={q.refresh}>Refresh{q.changes ? ` (${q.changes})` : ''}</Button>
    </header>
    <p className="rounded-xl bg-amber-500/10 p-3 text-amber-700">A reserved delivery is never resent automatically. Find the matching notification in the CRM, then record its ID and proof to close the reservation.</p>
    {!!(error || q.error) && <p role="alert" className="text-rose-500">{String(error || q.error)}</p>}
    {q.loading && !q.rows.length ? <p>Loading deliveries…</p> : !q.rows.length && <p className="rounded-xl border border-[var(--border-card)] p-4 opacity-70">No unconfirmed deliveries.</p>}
    {q.rows.map(row => {
      let item: Record<string, unknown> = {};
      try { item = JSON.parse(row.item || '{}'); } catch { /* show raw below */ }
      return <article key={row.id} className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
        <div className="flex flex-wrap items-center gap-2"><strong className="mr-auto break-all">{row.id}</strong><Badge tone="warning">{row.state}</Badge></div>
        <p className="opacity-75">Reserved {ist(row.stamp)} IST · run {row.runId || '—'}</p>
        <pre className="whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2">{row.item}</pre>
        <div className="space-y-2 rounded-lg bg-[var(--bg-input)] p-2">
          <input className={inputClass} placeholder="Existing notification ID" value={proofs[row.id] || ''} onChange={e => setProofs({ ...proofs, [row.id]: e.target.value })} />
          <textarea rows={2} className={inputClass} placeholder="Proof note · employee, title and body match" value={notes[row.id] || ''} onChange={e => setNotes({ ...notes, [row.id]: e.target.value })} />
          <Button size="sm" disabled={busy === row.id} onClick={() => void reconcile(row)}>Confirm existing notification</Button>
        </div>
        {!!Object.keys(item).length && <p className="text-[10px] opacity-60">Receipt: {String(item.title || '')} · {String(item.employeeId || item.to || '')}</p>}
      </article>;
    })}
    {!!q.total && <Pager page={q.page} limit={q.limit} total={q.total} totalPages={q.totalPages} onPage={q.setPage} noun="deliveries" />}
  </div>;
}

export function WorkflowOperations() {
  const [tab, set] = useState('health');
  const health = useLiveQuery(getHealth, { events: ['integrations'], deps: [] });
  const h = health.data;
  return <div className="space-y-4 text-xs text-[var(--text-primary)]">
    <header className="flex flex-wrap items-center gap-2">
      <Activity className="text-indigo-500" />
      <h2 className="mr-auto text-base font-bold">Operational health</h2>
      <Button size="sm" variant="secondary" icon={<RefreshCw size={13} />} onClick={health.refresh}>Refresh</Button>
    </header>
    {!!health.error && <p role="alert" className="text-rose-500">{String(health.error)}</p>}
    {health.loading && !h && <p>Loading health…</p>}
    {h && <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi label="Runs" value={n(h.runs)} hint={`${n(h.complete)} complete`} />
        <Kpi label="Needs review" value={n(h.failed)} hint={`${n(h.approvals)} awaiting approval`} tone={n(h.failed) ? 'danger' : undefined} />
        <Kpi label="Backlog" value={n(h.backlog)} hint={h.oldest ? `Oldest ${ist(h.oldest)} IST` : 'No waiting work due'} tone={n(h.backlog) ? 'warning' : undefined} />
        <Kpi label="Active workflows" value={n(h.activeWorkflows)} hint={`${n(h.waiting)} waiting · ${n(h.paused)} paused`} />
        <Kpi label="Retrying" value={n(h.retrying)} hint={`${n(h.stalled)} stalled past 15 min`} tone={n(h.retrying) || n(h.stalled) ? 'warning' : undefined} />
        <Kpi label="SLA clocks" value={n(h.clocks)} hint={`${n(h.dueSoon)} due in the next hour`} />
        <Kpi label="SLA breaches" value={n(h.breached)} hint={`${n(h.missedAck)} acknowledgement misses`} tone={n(h.breached) ? 'danger' : undefined} />
        <Kpi label="Open interventions" value={n(h.interventions)} tone={n(h.interventions) ? 'danger' : undefined} />
        <Kpi label="Unconfirmed deliveries" value={n(h.outstanding)} tone={n(h.outstanding) ? 'warning' : undefined} />
        <Kpi label="Event coverage" value={`${n(h.coverage)}%`} hint={`${n(h.unclassified)} unclassified rows`} tone={n(h.unclassified) ? 'warning' : undefined} />
      </div>
      <p className="opacity-70">Last successful run: {h.lastSuccess ? `${ist(h.lastSuccess)} IST` : '—'}</p>
    </>}
    <TabBar items={[{ key: 'health', label: 'Health' }, { key: 'interventions', label: 'Interventions' }, { key: 'deliveries', label: 'Delivery exceptions' }]} active={tab} onChange={set} ariaLabel="Workflow operations" />
    {tab === 'interventions' ? <Interventions /> : tab === 'deliveries' ? <Deliveries /> : <p className="rounded-xl border border-[var(--border-card)] p-4 opacity-70"><AlertTriangle size={14} className="mr-1 inline" /> Review open interventions and unconfirmed deliveries above. Operational KPIs refresh with integration events.</p>}
  </div>;
}
