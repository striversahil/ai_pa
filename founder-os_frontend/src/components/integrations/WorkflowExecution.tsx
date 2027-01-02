"use client";
import { useEffect, useMemo, useState } from 'react';
import { ReactFlow, Background, Controls, MarkerType } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Badge, Modal } from '@/components/ui';
import { useLiveQuery } from '@/hooks/useLiveData';
import { fmtIstDateTime as ist } from '@/lib/format';
import { recordName } from '@/integrations/workflow-triggers';
import { getDraft, type ListRow, type Trace } from '@/integrations/workflows';
import { FIT } from '@/integrations/useBottomPanel';
import { traceRuns } from '@/integrations/workflow-run';
import type { TileData } from '@/integrations/useCanvasNodes';
import { stepName, Tile } from './WorkflowTile';

const nodeTypes = { step: Tile };

function pretty(value?: string) {
  if (!value) return '—';
  try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; }
}

export function WorkflowExecutionView({ row, close }: { row: ListRow; close: () => void }) {
  const [selected, setSelected] = useState(0);
  const steps = useMemo<Trace[]>(() => { try { return JSON.parse(row.trace) as Trace[]; } catch { return []; } }, [row.trace]);
  const draft = useLiveQuery(() => getDraft(row.workflow || row.id, String(row.revision || '')), { events: [], deps: [row.id, row.revision] });
  const graph = draft.data?.graph;
  const [picked, setPicked] = useState<string>('');
  useEffect(() => { setPicked(steps[0]?.id || ''); setSelected(0); }, [row.id, steps]);
  const runs = useMemo(() => traceRuns(steps), [steps]);
  const nameOf = (step: Trace) => { const n = graph?.nodes.find(x => x.id === step.id); return n ? stepName(n) : step.kind; };
  const nodes = useMemo(() => (graph?.nodes || []).map(n => ({
    id: n.id, type: 'step', draggable: false, selectable: false, position: { x: n.x, y: n.y },
    data: { step: n, active: n.id === picked, hit: !!runs[n.id], visual: true, run: runs[n.id] } as TileData,
  })), [graph, runs, picked]);
  const edges = useMemo(() => (graph?.edges || []).map(e => {
    const color = steps.some(s => s.id === e.from && s.port === e.port) ? '#16a34a' : '#94a3b8';
    return { id: `${e.from}-${e.port}-${e.to}`, source: e.from, target: e.to, sourceHandle: e.port, label: e.port === 'next' ? '' : e.port,
      style: { stroke: color, strokeWidth: 2 }, markerEnd: { type: MarkerType.ArrowClosed, color } };
  }), [graph, steps]);
  const current = steps[selected];
  const attempts = steps.filter(s => s.outcome === 'retrying' || s.outcome === 'error').length;
  const elapsed = row.started && row.stamp ? Math.max(0, Date.parse(row.stamp) - Date.parse(row.started)) : 0;
  return <Modal full title={`Execution · ${row.name || row.workflow || row.id}`} bodyClassName="flex min-h-0 flex-1 flex-col text-xs text-[var(--text-primary)]" onClose={close}>
    <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border-card)] p-3">
      <Badge tone={row.state === 'complete' ? 'success' : ['held', 'uncertain'].includes(row.state) ? 'danger' : 'warning'}>{row.state}</Badge>
      <span>Run <code className="break-all">{row.id}</code></span>
      <span>Version v{row.revision}</span>
      <span>{recordName(row.ref)}</span>
      <span className="ml-auto opacity-70">{ist(row.started || row.stamp || row.due)} → {row.stamp ? ist(row.stamp) : '—'} IST · {(elapsed / 1000).toFixed(2)}s</span>
    </header>
    {row.reason && <p className="border-b border-[var(--border-card)] bg-amber-500/10 px-3 py-2 text-amber-700">{row.reason}</p>}
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1 bg-[var(--bg-input)]">
        {!!draft.error && <p className="p-3 text-rose-500">{String(draft.error)}</p>}
        {!graph && !draft.error && <p className="p-3 opacity-60">Loading pinned workflow version…</p>}
        {graph && <ReactFlow nodeTypes={nodeTypes} nodes={nodes} edges={edges} fitView fitViewOptions={FIT} minZoom={0.15} maxZoom={1.5}
          nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} panOnScroll>
          <Background gap={21} /><Controls />
        </ReactFlow>}
      </div>
      <aside className="w-[380px] space-y-3 overflow-auto border-l border-[var(--border-card)] p-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-[var(--bg-input)] p-2"><span className="opacity-60">Steps</span><strong className="block">{steps.length}</strong></div>
          <div className="rounded-lg bg-[var(--bg-input)] p-2"><span className="opacity-60">Errors / retries</span><strong className={`block ${attempts ? 'text-rose-500' : ''}`}>{attempts}</strong></div>
          <div className="rounded-lg bg-[var(--bg-input)] p-2"><span className="opacity-60">Started</span><strong className="block">{ist(row.started || row.stamp || row.due)}</strong></div>
          <div className="rounded-lg bg-[var(--bg-input)] p-2"><span className="opacity-60">Finished</span><strong className="block">{row.stamp ? ist(row.stamp) : '—'}</strong></div>
        </div>
        {!steps.length && <p className="opacity-60">No step trace recorded yet.</p>}
        <div className="space-y-1">
          <strong>Steps</strong>
          {steps.map((s, i) => <button key={i} onClick={() => { setSelected(i); setPicked(s.id); }}
            className={`block w-full rounded-lg p-2 text-left ${i === selected ? 'bg-indigo-500/15' : 'bg-[var(--bg-input)]'} ${s.outcome === 'error' || s.port === 'error' ? 'text-rose-600' : ''}`}>
            <div className="flex items-center gap-2"><b>{i + 1}. {nameOf(s)}</b><span className="ml-auto opacity-60">{s.iteration ? `[${s.iteration}] ` : ''}{s.outcome || s.port}</span></div>
            <div className="truncate opacity-75">{s.result}</div>
            <div className="text-[10px] opacity-55">{s.id.slice(0, 8)}{s.duration != null ? ` · ${s.duration}ms` : ''} · {ist(s.at)}</div>
          </button>)}
        </div>
        {current && <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-2">
          <strong>{nameOf(current)}</strong>
          <p className="opacity-70">Branch/outcome: <b>{current.port || '—'}</b> · {current.outcome || '—'}{current.iteration ? ` · iteration ${current.iteration}` : ''}{current.duration != null ? ` · ${current.duration}ms` : ''}</p>
          <p className="whitespace-pre-wrap break-words">{current.result}</p>
          <label className="block"><span className="opacity-60">Input snapshot</span>
            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2">{pretty(current.input)}</pre></label>
          <label className="block"><span className="opacity-60">Output snapshot</span>
            <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2">{pretty(current.output)}</pre></label>
        </section>}
      </aside>
    </div>
  </Modal>;
}
