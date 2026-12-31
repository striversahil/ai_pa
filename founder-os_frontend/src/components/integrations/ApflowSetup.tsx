"use client";

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button } from '@/components/ui';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { apflowAction, type ApflowStatus, type OutboundCall } from '@/integrations/gateway-api';
import type { InstanceView } from '@/integrations/gateway-types';
import { relAgo } from '@/lib/format';
import { useUnsavedWork } from '@/hooks/useUnsavedWork';
import { CopyButton, inputClass, selectClass } from './gateway-ui';

const section = 'space-y-3 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4 text-xs text-[var(--text-secondary)]';

export function OutboundActivity({ account }: { account: InstanceView }) {
  const [calls, setCalls] = useState<OutboundCall[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    void apflowAction<{ calls: OutboundCall[] }>(account.id, 'activity').then(r => setCalls(r.calls)).catch(e => setError(e.message));
  }, [account.id]);
  useEffect(load, [load]);
  return <section className={section}>
    <div className="flex items-center justify-between"><strong>Outbound API · {account.label}</strong><Button size="sm" variant="ghost" onClick={load}>Refresh</Button></div>
    {error || (!calls.length && 'No outbound calls recorded.')}
    <div className="max-h-60 overflow-auto divide-y divide-[var(--border-card)]">
      {calls.map((r, i) => <div key={i} className="flex flex-wrap items-center gap-2 py-2 text-[11px]">
        <code className="mr-auto">{r.operation}</code><span>{r.duration} ms · {relAgo(r.createdAt)}</span>
        <Badge tone={r.status >= 200 && r.status < 300 ? 'success' : 'danger'}>{r.status || 'Failed'}</Badge>
      </div>)}
    </div>
  </section>;
}

export function ApflowSetup({ accounts, selected, onSelect, onChanged }: {
  accounts: InstanceView[]; selected: InstanceView | null; onSelect: (id: string) => void; onChanged: () => void;
}) {
  const id = selected?.id;
  const [data, setData] = useState<ApflowStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [channels, setChannels] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [rotate, setRotate] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsavedWork(`ap-flow-setup-${id}`, dirty || busy);
  const run = useCallback(async (action = 'status', params = {}) => {
    if (!id) return;
    setBusy(true); setError(''); setMessage('');
    try {
      if (action !== 'status') {
        const result = await apflowAction(id, action, params);
        setMessage(result.message); onChanged();
        if (action === 'probe') return;
      }
      const info = await apflowAction<ApflowStatus>(id, 'status');
      setData(info);
      setDirty(false);
      const current = info.subscription?.events || [];
      setEvents(current.includes('*') ? info.catalog : [...new Set([...info.required, ...current])]);
      setChannels(info.subscription?.channels.join(', ') || '');
      setEnabled(info.subscription?.enabled ?? true);
    } catch (e: any) { setError(e.message || 'Could not reach ap_flow'); }
    finally { setBusy(false); setRotate(false); }
  }, [id, onChanged]);
  // Parent refreshes from live events must never discard edits or trigger another probe.
  useEffect(() => { void run(); }, [id]);
  if (!selected) return <p className={section}>Create an integration with a key that has read and webhooks:manage permissions.</p>;
  const sub = data?.subscription;
  return <div className="space-y-3">
    <div className="flex items-center gap-2">
      <select aria-label="ap_flow account" className={selectClass} disabled={busy} value={id} onChange={e => onSelect(e.target.value)}>
        {accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => run()}>{busy ? 'Working…' : 'Refresh'}</Button>
    </div>
    {error && <p role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>}
    {message && <p role="status" className="text-xs text-[var(--color-success)]">{message}</p>}
    {data && <>
      <section className={section}>
        <div className="flex justify-between"><strong>Outbound API</strong><Badge tone="success" dot>Authenticated</Badge></div>
        <code className="break-all">{selected.baseUrl}</code>
        <div className="flex flex-wrap gap-1">{data.scopes.map(s => <Badge key={s} tone="neutral">{s}</Badge>)}</div>
        <p>Test read access without changing external data.</p>
        <div className="flex flex-wrap gap-1">{['overview', 'dashboard', 'conversations/counts'].map(operation =>
          <Button key={operation} size="sm" disabled={busy} variant="secondary" onClick={() => run('probe', { operation })}>GET {operation}</Button>)}</div>
      </section>
      <section className={section} onChange={() => setDirty(true)}>
        <div className="flex justify-between"><strong>Inbound webhooks</strong>
          <Badge tone={data.managed && sub?.enabled && !data.legacy ? 'success' : 'warning'}>{data.legacy ? 'Legacy endpoint' : !data.managed ? 'Setup required' : sub?.enabled ? 'Active' : 'Paused'}</Badge></div>
        <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all">{selected.webhookUrl}</code><CopyButton value={selected.webhookUrl} label="Copy" /></div>
        {!data.catalog.length ? <p>Grant webhooks:manage to manage inbound events.</p> : <>
          {data.legacy && <p>The existing subscription will be tested and moved to this endpoint. Its ID and history are preserved.</p>}
          {!!data.duplicates?.length && <p className="text-amber-600">{data.duplicates.length} duplicate subscription{data.duplicates.length === 1 ? '' : 's'} also target this account. Saving will pause them after the selected subscription passes its signed test.</p>}
          {sub && <p>Last delivery: {sub.lastSuccess ? relAgo(sub.lastSuccess) : '—'} · Last failure: {sub.lastFailure ? relAgo(sub.lastFailure) : '—'}</p>}
          <label className="flex gap-2"><input type="checkbox" checked={enabled} disabled={busy} onChange={e => setEnabled(e.target.checked)} /> Receive events</label>
          {!enabled && <p className="text-amber-600">ap_flow does not queue new events while paused. They will not arrive on resume.</p>}
          <strong className="block">Event routing</strong>
          <p>Required events go to lead classification and Quick Capture. Other events are recorded in Activity only.</p>
          <div className="grid gap-2 sm:grid-cols-2">{data.catalog.map(e => <label key={e} className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" checked={events.includes(e)} disabled={busy || data.required.includes(e)}
              onChange={ev => setEvents(ev.target.checked ? [...events, e] : events.filter(v => v !== e))} />{e}
            {data.required.includes(e) && <Badge tone="neutral">Required</Badge>}
          </label>)}</div>
          <label className="block">Channels · comma-separated, blank for all
            <input className={inputClass} disabled={busy} value={channels} onChange={e => setChannels(e.target.value)} placeholder="WHATSAPP, META_ADS" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => run('save', { events, enabled, channels: channels.toUpperCase().split(/[\s,]+/).filter(Boolean) })}>
              {data.legacy ? 'Adopt existing subscription' : data.managed ? 'Save subscription' : 'Connect webhook'}
            </Button>
            {data.managed && <><Button size="sm" variant="secondary" disabled={busy || !sub?.enabled} onClick={() => run('test')}>Send test</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRotate(true)}>Rotate signing secret</Button></>}
          </div>
        </>}
      </section>
      {!!data.deliveries.length && <section className={section}><strong>Recent deliveries from ap_flow</strong>
        {data.deliveries.map(d => <div key={d.id} className="flex flex-wrap items-center gap-2 text-[11px]">
          <code className="mr-auto">{d.event}</code>{relAgo(d.at)} · {d.attempts} attempts · {d.http || '—'}
          <Badge tone={d.status === 'DELIVERED' ? 'success' : 'warning'}>{d.status}</Badge>
          {d.status === 'FAILED' && <Button size="sm" variant="secondary" disabled={busy || !sub?.enabled} onClick={() => run('replay', { deliveryId: d.id })}>Retry</Button>}
        </div>)}
      </section>}
    </>}
    <ConfirmDialog open={rotate} busy={busy} title="Rotate signing secret?" message="The current signing secret will stop working. Founder OS will store the new secret and test active delivery." confirmLabel="Rotate" onCancel={() => setRotate(false)} onConfirm={() => void run('rotate')} />
  </div>;
}
