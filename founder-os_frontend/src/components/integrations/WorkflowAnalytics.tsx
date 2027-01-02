"use client";
import { useCallback, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { useLiveQuery } from '@/hooks/useLiveData';
import { getAnalytics, getHealth, type AnalyticsWorkflow } from '@/integrations/workflows';
import { selectClass } from './gateway-ui';

const inr = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Math.round(n || 0));
function Card({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
    <div className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">{label}</div>
    <div className="mt-1 text-xl font-extrabold text-[var(--text-primary)]">{value}</div>
    {hint && <div className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">{hint}</div>}
  </div>;
}
export function WorkflowAnalytics() {
  const [days, setDays] = useState(30);
  const query = useLiveQuery(useCallback(() => getAnalytics('', days), [days]), { events: ['integrations'], deps: [days] });
  const health = useLiveQuery(getHealth, { events: ['integrations'], deps: [] });
  const data = query.data;
  const workflows: AnalyticsWorkflow[] = data?.workflows || [];
  const totals = workflows.reduce((acc, w) => ({
    runs: acc.runs + w.runs, complete: acc.complete + w.complete, sent: acc.sent + w.sent,
    delivered: acc.delivered + w.delivered, read: acc.read + w.read, failed: acc.failed + w.failed,
    converted: acc.converted + w.converted, value: acc.value + w.value,
    tracked: acc.tracked + (w.sla?.tracked || 0), met: acc.met + (w.sla?.met || 0),
    breached: acc.breached + (w.sla?.breached || 0), missedAck: acc.missedAck + (w.sla?.missedAck || 0),
    escalations: acc.escalations + (w.sla?.escalations || 0), open: acc.open + (w.sla?.open || 0),
  }), { runs: 0, complete: 0, sent: 0, delivered: 0, read: 0, failed: 0, converted: 0, value: 0,
    tracked: 0, met: 0, breached: 0, missedAck: 0, escalations: 0, open: 0 });
  const compliance = totals.met + totals.breached ? Math.round((totals.met / (totals.met + totals.breached)) * 100) : null;
  return <div className="space-y-3 text-xs text-[var(--text-primary)]">
    <header className="flex flex-wrap items-center gap-2">
      <BarChart3 className="text-indigo-500" />
      <h2 className="mr-auto text-base font-bold">Workflow analytics</h2>
      <select aria-label="Period" className={`${selectClass} max-w-36`} value={days} onChange={e => setDays(Number(e.target.value))}>
        <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last year</option>
      </select>
      <Button size="sm" variant="secondary" onClick={query.refresh}>Refresh</Button>
    </header>
    {!!query.error && <p role="alert" className="text-rose-500">{String(query.error)}</p>}
    {query.loading && !data && <p>Loading analytics…</p>}
    {data && <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Card label="Runs" value={inr(totals.runs)} hint={`${inr(totals.complete)} completed`} />
        <Card label="Messages sent" value={inr(totals.sent)} hint={`${inr(totals.delivered)} delivered · ${inr(totals.read)} read`} />
        <Card label="Failed sends" value={inr(totals.failed)} hint="WhatsApp + email receipts" />
        <Card label="Converted" value={inr(totals.converted)} hint={`₹${inr(totals.value)} · ${data.attributionWindowDays}d window`} />
      </div>
      {health.data&&<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Card label="Event coverage" value={`${health.data.coverage}%`} hint={`${health.data.unclassified} unclassified rows`} />
        <Card label="Delivery exceptions" value={health.data.outstanding} hint="Reserved notifications awaiting proof" />
        <Card label="Execution backlog" value={health.data.backlog} hint={health.data.oldest?`Oldest ${new Date(health.data.oldest).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST`:'Nothing due'} />
        <Card label="Retries / stalled" value={`${health.data.retrying} / ${health.data.stalled}`} hint="Automatic retry and recovery" />
      </div>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Card label="SLA compliance" value={compliance === null ? '—' : `${compliance}%`} hint={`${inr(totals.met)} met · ${inr(totals.open)} running`} />
        <Card label="SLA breaches" value={inr(totals.breached)} hint="Completion deadline missed" />
        <Card label="Acknowledgement misses" value={inr(totals.missedAck)} hint="Not acknowledged by deadline" />
        <Card label="Escalations opened" value={inr(totals.escalations)} hint="Management interventions" />
      </div>
      {!workflows.length ? <p className="rounded-xl border border-[var(--border-card)] p-4 text-[var(--text-secondary)]">No workflow executions in this period.</p> :
        <div className="overflow-x-auto rounded-xl border border-[var(--border-card)]">
          <table className="w-full min-w-[860px] text-left text-[11px]">
            <thead className="bg-[var(--bg-input)] text-[9px] uppercase tracking-wide text-[var(--text-tertiary)]">
              <tr><th className="px-3 py-2">Workflow</th><th className="px-3 py-2">Runs</th><th className="px-3 py-2">Completed</th>
                <th className="px-3 py-2">Needs review</th><th className="px-3 py-2">Sent</th><th className="px-3 py-2">Delivered</th>
                <th className="px-3 py-2">Read</th><th className="px-3 py-2">Failed</th><th className="px-3 py-2">SLA</th>
                <th className="px-3 py-2">Converted</th><th className="px-3 py-2">Value</th></tr>
            </thead>
            <tbody>{workflows.map(w => <tr key={w.id} className="border-t border-[var(--border-card)] align-top">
              <td className="px-3 py-2"><strong>{w.name}</strong><div className="text-[10px] text-[var(--text-tertiary)]">{w.source || '—'}</div></td>
              <td className="px-3 py-2">{inr(w.runs)}</td><td className="px-3 py-2">{inr(w.complete)}</td>
              <td className="px-3 py-2">{w.needsReview ? <Badge tone="warning">{w.needsReview}</Badge> : 0}</td>
              <td className="px-3 py-2">{inr(w.sent)}</td><td className="px-3 py-2">{inr(w.delivered)}</td>
              <td className="px-3 py-2">{inr(w.read)}</td><td className="px-3 py-2">{inr(w.failed)}</td>
              <td className="px-3 py-2">{!w.sla?.tracked ? '—' : <>
                <div>{inr(w.sla.met)} met · {w.sla.breached ? <span className="text-rose-500">{inr(w.sla.breached)} breached</span> : '0 breached'}</div>
                <div className="text-[10px] text-[var(--text-tertiary)]">{inr(w.sla.missedAck)} ack misses · {inr(w.sla.escalations)} escalations{w.sla.avgHours ? ` · ${w.sla.avgHours.toFixed(1)}h avg` : ''}</div>
              </>}</td>
              <td className="px-3 py-2">{inr(w.converted)}</td><td className="px-3 py-2">₹{inr(w.value)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      {!!data.daily.length && <div className="rounded-xl border border-[var(--border-card)] p-3">
        <strong>Daily runs (IST)</strong>
        <div className="mt-2 flex h-24 items-end gap-1 overflow-x-auto">{data.daily.map(d => <div key={d.day} title={`${d.day}: ${d.runs} runs`} className="min-w-3 flex-1 rounded-t bg-indigo-500/60" style={{ height: `${Math.max(4, (d.runs / Math.max(1, ...data.daily.map(x => x.runs))) * 80)}px` }} />)}</div>
      </div>}
    </>}
  </div>;
}
