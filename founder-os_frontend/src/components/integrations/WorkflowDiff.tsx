"use client";
import { useEffect, useState } from 'react';
import { Badge, Button, Modal } from '@/components/ui';
import { getDiff, type WorkflowDiff as Diff } from '@/integrations/workflows';

export function WorkflowDiffView({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [data, set] = useState<Diff | null>(null);
  const [error, warn] = useState('');
  useEffect(() => {
    let live = true;
    getDiff(id).then(v => { if (live) set(v); }).catch(e => { if (live) warn(e instanceof Error ? e.message : 'Could not load versions'); });
    return () => { live = false; };
  }, [id]);
  return <Modal title={`Changes · ${name}`} onClose={onClose} full>
    <div className="space-y-4 text-xs text-[var(--text-primary)]">
      {error && <p role="alert" className="text-rose-500">{error}</p>}
      {!data && !error && <p>Loading version comparison…</p>}
      {data && <>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">{data.from}</Badge><span>→</span><Badge tone="info">{data.to}</Badge>
          <span className="ml-auto opacity-70">{data.summary.nodesAdded} added · {data.summary.nodesRemoved} removed · {data.summary.nodesChanged} changed</span>
        </div>
        {data.name && <p className="rounded-lg bg-amber-500/10 p-2">Renamed from <b>{data.name.from}</b> to <b>{data.name.to}</b></p>}
        {data.account && <p className="rounded-lg bg-amber-500/10 p-2">Messaging account changed from {data.account.from || 'CRM only'} to {data.account.to || 'CRM only'}</p>}
        {!data.nodes.added.length && !data.nodes.removed.length && !data.nodes.changed.length && !data.edges.added.length && !data.edges.removed.length && !data.name && !data.account
          && <p className="opacity-70">No configuration differences between these versions.</p>}
        <section className="space-y-2">
          <strong>Node changes</strong>
          {data.nodes.added.map(n => <p key={`a-${n.id}`} className="rounded-lg bg-teal-500/10 p-2 text-teal-700">+ {n.kind} · {n.label || n.id} <span className="opacity-60">({n.id.slice(0, 8)})</span></p>)}
          {data.nodes.removed.map(n => <p key={`r-${n.id}`} className="rounded-lg bg-rose-500/10 p-2 text-rose-700">− {n.kind} · {n.label || n.id} <span className="opacity-60">({n.id.slice(0, 8)})</span></p>)}
          {data.nodes.changed.map(n => <article key={n.id} className="rounded-lg border border-[var(--border-card)] p-2">
            <strong>{n.label || n.kind} <span className="opacity-60">({n.id.slice(0, 8)})</span></strong>
            {n.fields.map(f => <div key={f.key} className="mt-1 grid gap-1 sm:grid-cols-[120px_1fr]">
              <span className="font-semibold opacity-70">{f.key}</span>
              <span className="space-y-1"><code className="block whitespace-pre-wrap break-all rounded bg-rose-500/10 p-1">{f.from}</code>
                <code className="block whitespace-pre-wrap break-all rounded bg-teal-500/10 p-1">{f.to}</code></span>
            </div>)}
          </article>)}
        </section>
        <section className="space-y-2">
          <strong>Connection changes</strong>
          {data.edges.added.map(e => <p key={`ea-${e.from}-${e.to}-${e.port}`} className="rounded-lg bg-teal-500/10 p-2 text-teal-700">+ {e.from} → {e.to} ({e.port})</p>)}
          {data.edges.removed.map(e => <p key={`er-${e.from}-${e.to}-${e.port}`} className="rounded-lg bg-rose-500/10 p-2 text-rose-700">− {e.from} → {e.to} ({e.port})</p>)}
        </section>
        <Button size="sm" variant="secondary" onClick={onClose}>Close</Button>
      </>}
    </div>
  </Modal>;
}
