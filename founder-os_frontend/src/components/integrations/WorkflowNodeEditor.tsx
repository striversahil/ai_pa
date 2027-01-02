"use client";
import { useEffect, useMemo, useState } from 'react';
import { Check, FlaskConical, Clipboard, Pin, Play, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { labels, type Graph, type Library, type Step } from '@/integrations/workflows';
import { buildDataGroups, flattenTree, workflowTestKey, type PreviewField } from '@/integrations/workflow-data';
import { testStep, useWorkflowPreview, type NodeTest, type RecordChoice } from '@/integrations/useWorkflowPreview';
import { WorkflowDataExplorer } from './WorkflowDataExplorer';
import { FieldDragChip, fieldDrag, useFieldDrag } from './WorkflowFieldDrag';
import { WorkflowRecordPicker } from './WorkflowRecordPicker';
import { Inspector, type Connection } from './WorkflowInspector';
import type { Starting } from './WorkflowStartSettings';
import { stepName } from './WorkflowTile';
import { glyph, stepIcon } from './WorkflowGlyph';
import { recordFree, sourceFields } from '@/integrations/workflow-triggers';
import { VisualFieldContext, type PickerField } from './WorkflowVisualContext';
import { inputClass } from './gateway-ui';

function ResultStatus({ test }: { test: NodeTest }) {
  const failed = test.step.port === 'error' || ['error', 'held', 'uncertain'].includes(String(test.step.outcome || ''));
  return <div className={`flex items-center gap-1.5 text-xs font-semibold ${failed ? 'text-rose-600 dark:text-rose-300' : 'text-teal-700 dark:text-teal-300'}`}>
    {failed ? <X size={14} /> : <Check size={14} />}
    {failed ? 'Simulation needs attention' : 'Simulation successful'}
  </div>;
}

function SettingsPanel({ n, patch, canEdit }: { n: Step; patch: (patch: Partial<Step>) => void; canEdit: boolean }) {
  const numberField = (key: string, label: string) => <label className="block space-y-1">
    {label}
    <input className={inputClass} disabled={!canEdit} type="number" min={0} value={n[key] === undefined ? '' : String(n[key])}
      onChange={(event) => {
        const raw = event.target.value;
        if (raw === '') patch({ [key]: undefined });
        else patch({ [key]: Number(raw) });
      }} />
  </label>;
  return <fieldset disabled={!canEdit} className="space-y-3 text-xs">
    <label className="block space-y-1">Node name
      <input aria-label="Node name" className={inputClass} value={String(n.label || '')} maxLength={120} onChange={(event) => patch({ label: event.target.value })} />
    </label>
    <label className="flex items-center gap-2"><input type="checkbox" checked={!!n.disabled} disabled={n.kind === 'trigger'} onChange={(event) => patch({ disabled: event.target.checked })} /> Disabled (skipped during runs)</label>
    <div className="rounded-lg bg-[var(--bg-input)] p-2 text-[10px] opacity-70">
      Node ID <code className="break-all">{n.id}</code>. Variable references use this stable ID when the display name changes.
    </div>
    {n.kind !== 'trigger' && <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {numberField('expires', 'Expiry minutes')}
      {numberField('retries', 'Retry attempts')}
      {numberField('retryMinutes', 'Retry delay (min)')}
    </div>}
    <p className="text-[10px] opacity-60">Retries apply to transient failures. Expiry applies to approval waits.</p>
  </fieldset>;
}

function OutputPanel({ test, stale, busy, onRun, onPin, onUnpin, pinned, nodeId }: {
  test?: { result?: NodeTest; error?: string }; stale?: boolean; busy: boolean; onRun: () => void; onPin?: (node: string, output: unknown) => void; onUnpin?: () => void; pinned?: boolean; nodeId: string;
}) {
  const pretty = test?.result ? JSON.stringify(test.result.output, null, 2) : '';
  return <section className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-2.5">
    <div className="flex items-center justify-between gap-2">
      <strong className="uppercase tracking-[0.2em] opacity-70">Output</strong>
    </div>
    {stale && <p role="status" className="rounded-lg bg-amber-500/10 p-2 text-[11px] text-amber-700 dark:text-amber-200">Inputs changed after the previous test. Test this step again for a fresh result.</p>}
    {test?.error ? <p role="alert" className="break-words rounded-lg bg-rose-500/10 p-2 text-rose-600 dark:text-rose-300">{test.error}</p>
      : test?.result ? <>
        <ResultStatus test={test.result} />
        <p className="text-[10px] opacity-60">Simulated execution · duration {test.result.step.duration != null ? `${test.result.step.duration} ms` : '—'} · branch {test.result.step.port}</p>
        <p className="break-words rounded-lg bg-[var(--bg-input)] p-2 text-[11px]">{test.result.step.result}</p>
        <div className="flex flex-wrap gap-2">
          {pretty && <button type="button" className="inline-flex items-center gap-1 text-indigo-500" onClick={() => void navigator.clipboard?.writeText(pretty)}><Clipboard size={12} /> Copy JSON</button>}
          {onPin && <button type="button" className="inline-flex items-center gap-1 text-violet-500" onClick={() => onPin(nodeId, test.result!.output)}><Pin size={12} /> {pinned ? 'Update pinned output' : 'Pin output'}</button>}
          {pinned && onUnpin && <button type="button" className="inline-flex items-center gap-1 text-rose-500" onClick={onUnpin}><X size={12} /> Unpin output</button>}
        </div>
        <pre className="min-h-0 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2 text-[11px]">{pretty}</pre>
        <details><summary className="cursor-pointer text-[11px] font-medium">Resolved input data</summary>
          <pre className="mt-1 max-h-52 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2 text-[11px]">{JSON.stringify(test.result.input, null, 2)}</pre>
        </details>
      </> : <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border-card)] p-4 text-center opacity-65">
        <strong className="text-[11px]">No output data</strong>
        <Button size="sm" variant="secondary" icon={<Play size={12} />} disabled={busy} onClick={onRun}>{busy ? 'Testing…' : 'Test step'}</Button>
        <p className="text-[10px]">Nothing is sent or written.</p>
      </div>}
  </section>;
}

export function WorkflowNodeEditor({
  id, graph, node, source, library, json, record, choose, allowRecords = true, canEdit, onPatch, onClose, onPin, onUnpin, storedTest, onTest, connection, starting,
}: {
  connection?: Connection; starting?: Starting;
  id?: string; graph: Graph; node: Step; source: string; library: Library; json: string; record?: RecordChoice;
  choose: (record?: RecordChoice) => void; allowRecords?: boolean; canEdit: boolean; onPatch: (patch: Partial<Step>) => void;
  onClose: () => void; onPin?: (nodeId: string, output: unknown) => void; onUnpin?: (nodeId: string) => void;
  storedTest?: { graphKey: string; result?: NodeTest; error?: string };
  onTest?: (next: { graphKey: string; result?: NodeTest; error?: string } | undefined) => void;
}) {
  const { preview, error: previewError } = useWorkflowPreview(graph, node.id, json, record, id);
  const [chosenTab, setTab] = useState<'parameters' | 'settings'>('parameters');
  const [chosenPane, setPane] = useState<'input' | 'parameters' | 'output'>('parameters');
  // Lifting a field brings its possible targets into view; they stay after a
  // drop and the previous view returns after a cancel.
  const dragging = !!useFieldDrag().field;
  const tab = dragging ? 'parameters' : chosenTab, pane = dragging ? 'parameters' : chosenPane;
  useEffect(() => fieldDrag.subscribe(() => {
    if (fieldDrag.snapshot().dropped) { setTab('parameters'); setPane('parameters'); }
  }), []);
  // Esc returns to the canvas, unless a drag, menu or open list is using it. The
  // builder swallows Esc before React sees it, so listen at the window.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || fieldDrag.snapshot().field || document.querySelector('[role=menu],[role=listbox]')) return;
      event.preventDefault(); event.stopImmediatePropagation(); onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const [recordOpen, setRecordOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localTest, setTest] = useState<{ graphKey: string; result?: NodeTest; error?: string }>();
  const graphKey = useMemo(() => workflowTestKey(graph, json, record?.id || ''), [graph, json, record]);
  const test = localTest ?? storedTest;
  const current = test?.graphKey === graphKey ? test : undefined;
  const stale = !current && !!test;
  const fields = (preview?.fields || []) as PreviewField[];
  const keys = useMemo(() => sourceFields(library, graph.nodes.find(n => n.kind === 'trigger')), [library, graph]);
  const records = allowRecords && !recordFree(source);
  const groups = useMemo(
    () => buildDataGroups(graph, node.id, fields, keys, library.nodeOutputs || {}, labels, source),
    [graph, node.id, fields, keys, library.nodeOutputs, source],
  );
  const pickerFields = useMemo<PickerField[]>(() => {
    const out: PickerField[] = [];
    const seen = new Set<string>();
    for (const group of groups) {
      for (const { node: leaf } of flattenTree(group.fields)) {
        if (seen.has(leaf.path)) continue;
        seen.add(leaf.path);
        out.push({ path: leaf.path, label: `${group.label} › ${leaf.value !== undefined ? leaf.label : leaf.label}`, value: leaf.value, type: leaf.type, group: group.label });
      }
    }
    for (const field of fields) {
      if (seen.has(field.path)) continue;
      seen.add(field.path);
      out.push({ path: field.path, label: field.path, value: field.value, type: field.type });
    }
    return out;
  }, [groups, fields]);
  const nodeLabel = stepName(node) || node.id;
  let pinned = false;
  try { pinned = !!JSON.parse(json)?.pinned?.[node.id]; } catch { /* invalid test JSON is shown in console */ }
  async function runStep() {
    setBusy(true); setTest(undefined);
    try {
      const next = { graphKey, result: await testStep(graph, node.id, json, record, id) };
      setTest(next); onTest?.(next);
    } catch (error) {
      const next = { graphKey, error: error instanceof Error ? error.message : String(error) };
      setTest(next); onTest?.(next);
    } finally { setBusy(false); }
  }
  const paneButton = (key: typeof pane, label: string) => <button type="button" key={key} aria-pressed={pane === key}
    className={`rounded-lg px-3 py-1.5 ${pane === key ? 'bg-indigo-500/15 font-semibold text-indigo-600 dark:text-indigo-300' : 'opacity-65'}`}
    onClick={() => setPane(key)}>{label}</button>;
  const paneClass = (key: typeof pane, extra: string) => `${pane === key ? 'flex' : 'hidden'} min-h-0 flex-col xl:flex ${extra}`;
  return <div className="absolute inset-0 z-20 bg-black/50 p-2 sm:p-4" data-testid="workflow-node-editor" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
   <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] shadow-2xl">
    <FieldDragChip />
    <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border-card)] p-3">
      {glyph(stepIcon(node), 24)}
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-wide opacity-55">{labels[node.kind] || node.kind}</div>
        <strong className="block max-w-[46vw] truncate text-sm">{nodeLabel}</strong>
      </div>
      <span className="ml-auto flex flex-wrap items-center gap-2 text-[11px] opacity-70">
        {recordFree(source) ? 'Using example values' : record ? <>{source} · <button type="button" className="text-indigo-500" onClick={() => choose()}>Use test JSON</button></> : 'Using test JSON'}
        {records && <button type="button" aria-expanded={recordOpen} className="text-indigo-500" onClick={() => setRecordOpen(!recordOpen)}>{recordOpen ? 'Close record picker' : 'Choose CRM record'}</button>}
      </span>
      <button type="button" aria-label="Back to canvas" title="Back to canvas" className="rounded p-1.5 hover:bg-indigo-500/10" onClick={onClose}><X size={17} /></button>
    </header>
    {recordOpen && records && <div className="border-b border-[var(--border-card)] p-2"><WorkflowRecordPicker source={source} choose={(row) => { choose(row); setRecordOpen(false); }} /></div>}
    <div className="flex gap-1 border-b border-[var(--border-card)] px-3 py-1.5 xl:hidden">
      {paneButton('input', 'Input')}{paneButton('parameters', 'Parameters')}{paneButton('output', 'Output')}
    </div>
    <VisualFieldContext.Provider value={{ preview, error: previewError, fields: pickerFields, nodeLabel, readOnly: !canEdit }}>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-auto p-2 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)_minmax(0,0.9fr)] xl:overflow-hidden">
        <div className={paneClass('input', '')}>
          <WorkflowDataExplorer groups={groups} rawFields={fields} readOnly={!canEdit} />
        </div>
        <div className={paneClass('parameters', 'flex min-h-0 flex-col gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-2.5 overflow-hidden')}>
          <div className="flex gap-1 border-b border-[var(--border-card)] pb-1 text-xs">
            {(['parameters', 'settings'] as const).map((key) => <button type="button" key={key} aria-pressed={tab === key}
              className={`rounded px-2 py-1 capitalize ${tab === key ? 'bg-indigo-500/15 font-semibold text-indigo-600 dark:text-indigo-300' : 'opacity-65'}`}
              onClick={() => setTab(key)}>{key}</button>)}
            {node.kind !== 'note' && <Button size="sm" className="ml-auto" icon={<FlaskConical size={13} />} disabled={busy} onClick={() => void runStep()}>{busy ? 'Testing…' : 'Test step'}</Button>}
          </div>
          <div className="min-h-0 flex-1 overflow-auto pr-1">
            {tab === 'parameters'
              ? <fieldset disabled={!canEdit} className="min-w-0 space-y-3">
                <Inspector n={node} patch={onPatch} source={source} library={library} account={graph.account} nodes={graph.nodes} connection={connection} starting={starting} hideHeader hideName />
              </fieldset>
              : <SettingsPanel n={node} patch={onPatch} canEdit={canEdit} />}
          </div>
        </div>
        <div className={paneClass('output', '')}>
          <OutputPanel test={current} stale={stale} busy={busy} pinned={pinned} onRun={() => void runStep()} onPin={canEdit ? onPin : undefined} onUnpin={canEdit && onUnpin ? () => onUnpin(node.id) : undefined} nodeId={node.id} />
        </div>
      </div>
    </VisualFieldContext.Provider>
   </div>
  </div>;
}
