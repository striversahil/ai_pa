"use client";
import { useEffect, useMemo, useState } from 'react';
import { ReactFlow, Background, Controls, Handle, Position, MarkerType } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Badge, Modal } from '@/components/ui';
import { useLiveQuery } from '@/hooks/useLiveData';
import { fmtIstDateTime as ist } from '@/lib/format';
import { getDraft, labels, type ListRow, type Step, type Trace } from '@/integrations/workflows';

function StepNode({ data }: { data: { step: Step; hit: Trace | undefined; selected: boolean } }) {
  const { step, hit, selected } = data;
  const tone = hit?.outcome === 'error' || hit?.port === 'error' ? 'border-rose-500 bg-rose-500/10'
    : hit ? 'border-teal-500 bg-teal-500/10' : 'border-[var(--border-card)] bg-[var(--bg-card)] opacity-60';
  return <div className={`w-[190px] rounded-xl border-2 p-2 text-xs shadow-sm ${tone} ${selected ? 'ring-2 ring-indigo-500' : ''}`}>
    <Handle type="target" position={Position.Left} />
    <div className="text-[9px] uppercase tracking-wide opacity-60">{labels[step.kind] || step.kind}</div>
    <strong className="block truncate">{step.label || step.kind}</strong>
    {hit && <span className="mt-1 block truncate text-[10px]">{hit.outcome || hit.port}{hit.iteration ? ` · ${hit.iteration}` : ''}</span>}
    {step.kind !== 'stop' && step.kind !== 'note' && <Handle type="source" position={Position.Right} />}
  </div>;
}
const nodeTypes = { exec: StepNode };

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
  const hitsBy = useMemo(() => {
    const map = new Map<string, Trace>();
    for (const s of steps) map.set(s.id, s);
    return map;
  }, [steps]);
  const nodes = useMemo(() => (graph?.nodes || []).map(n => ({
    id: n.id, type: 'exec', draggable: false, selectable: false,
    position: { x: n.x, y: n.y }, data: { step: n, hit: hitsBy.get(n.id), selected: n.id === picked },
  })), [graph, hitsBy, picked]);
  const edges = useMemo(() => (graph?.edges || []).map(e => ({
    id: `${e.from}-${e.port}-${e.to}`, source: e.from, target: e.to, sourceHandle: e.port,
    animated: steps.some(s => s.id === e.from && s.port === e.port),
    style: { stroke: ['no', 'error', 'timeout'].includes(e.port) ? '#e56e58' : '#089e91', strokeWidth: 2 },
    markerEnd: { type: MarkerType.ArrowClosed },
  })), [graph, steps]);
  const current = steps[selected];
  const attempts = steps.filter(s => s.outcome === 'retrying' || s.outcome === 'error').length;
  const elapsed = row.started && row.stamp ? Math.max(0, Date.parse(row.stamp) - Date.parse(row.started)) : 0;
  return <Modal full title={`Execution · ${row.name || row.workflow || row.id}`} bodyClassName="flex min-h-0 flex-1 flex-col text-xs text-[var(--text-primary)]" onClose={close}>
    <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border-card)] p-3">
      <Badge tone={row.state === 'complete' ? 'success' : ['held', 'uncertain'].includes(row.state) ? 'danger' : 'warning'}>{row.state}</Badge>
      <span>Run <code className="break-all">{row.id}</code></span>
      <span>Version v{row.revision}</span>
      <span>Record {row.ref || '—'}</span>
      <span className="ml-auto opacity-70">{ist(row.started || row.stamp || row.due)} → {row.stamp ? ist(row.stamp) : '—'} IST · {(elapsed / 1000).toFixed(2)}s</span>
    </header>
    {row.reason && <p className="border-b border-[var(--border-card)] bg-amber-500/10 px-3 py-2 text-amber-700">{row.reason}</p>}
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1 bg-[var(--bg-input)]">
        {!!draft.error && <p className="p-3 text-rose-500">{String(draft.error)}</p>}
        {!graph && !draft.error && <p className="p-3 opacity-60">Loading pinned workflow version…</p>}
        {graph && <ReactFlow nodeTypes={nodeTypes} nodes={nodes} edges={edges} fitView minZoom={0.15} maxZoom={1.5}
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
            <div className="flex items-center gap-2"><b>{i + 1}. {s.kind}</b><span className="ml-auto opacity-60">{s.iteration ? `[${s.iteration}] ` : ''}{s.outcome || s.port}</span></div>
            <div className="truncate opacity-75">{s.result}</div>
            <div className="text-[10px] opacity-55">{s.id.slice(0, 8)}{s.duration != null ? ` · ${s.duration}ms` : ''} · {ist(s.at)}</div>
          </button>)}
        </div>
        {current && <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-2">
          <strong>Selected step · {current.kind} · {current.id}</strong>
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
