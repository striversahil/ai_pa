"use client";
import { useEffect, useState } from 'react';
import { Badge, Button, Modal } from '@/components/ui';
import { getDependencies, type WorkflowDependencies as Deps } from '@/integrations/workflows';

export function WorkflowDependenciesView({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [data, set] = useState<Deps | null>(null);
  const [error, warn] = useState('');
  useEffect(() => {
    let live = true;
    getDependencies(id).then(v => { if (live) set(v); }).catch(e => { if (live) warn(e instanceof Error ? e.message : 'Could not load dependencies'); });
    return () => { live = false; };
  }, [id]);
  return <Modal title={`Dependencies · ${name}`} onClose={onClose}>
    <div className="space-y-4 text-xs text-[var(--text-primary)]">
      {error && <p role="alert" className="text-rose-500">{error}</p>}
      {!data && !error && <p>Loading dependencies…</p>}
      {data && <>
        <section className="space-y-2">
          <strong>Used by · {data.parents.length} workflow(s)</strong>
          {!data.parents.length && <p className="opacity-60">No other workflow calls this one.</p>}
          {data.parents.map(p => <article key={p.id} className="rounded-xl border border-[var(--border-card)] p-2">
            <div className="flex flex-wrap items-center gap-2"><strong className="mr-auto">{p.name}</strong>
              {p.archived && <Badge tone="neutral">Archived</Badge>}
              <Badge tone={p.enabled ? 'success' : 'neutral'}>{p.enabled ? 'Active' : 'Not active'}</Badge>
            </div>
            <p className="mt-1 opacity-70">{p.scopes.join(' · ')}</p>
          </article>)}
          <p className="opacity-60">Publishing changes to this workflow affects future calls; pending runs keep their pinned version.</p>
        </section>
        <section className="space-y-2">
          <strong>Calls · {data.children.length} workflow(s)</strong>
          {!data.children.length && <p className="opacity-60">This workflow does not call child workflows.</p>}
          {data.children.map(c => <article key={`${c.node}-${c.id}-${c.revision}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-card)] p-2">
            <span className="mr-auto">{c.name || c.id || 'Choose workflow'} <span className="opacity-60">v{c.revision} · node {c.node.slice(0, 8)}</span></span>
            {c.missing && <Badge tone="danger">Missing</Badge>}
            {!c.missing && c.archived && <Badge tone="warning">Archived</Badge>}
            {!c.missing && !c.archived && <Badge tone={c.enabled ? 'success' : 'neutral'}>{c.enabled ? 'Active' : 'Not active'}</Badge>}
          </article>)}
        </section>
        <Button size="sm" variant="secondary" onClick={onClose}>Close</Button>
      </>}
    </div>
  </Modal>;
}
