"use client";
import { useState } from 'react';
import { CheckCircle2, Clock3, Loader2, MinusCircle, Play, X, XCircle } from 'lucide-react';
import { Button } from '@/components/ui';
import { labels } from '@/integrations/workflows';
import { stepTone, type RunState } from '@/integrations/workflow-run';
import type { RecordChoice } from '@/integrations/useWorkflowPreview';
import { inputClass, textareaClass } from './gateway-ui';

const stepIcons = {
  failed: <XCircle size={13} className="mt-0.5 shrink-0 text-rose-500" />,
  skipped: <MinusCircle size={13} className="mt-0.5 shrink-0 text-slate-400" />,
  waiting: <Clock3 size={13} className="mt-0.5 shrink-0 text-amber-500" />,
  success: <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-green-600" />,
};

export function WorkflowRunConsole({
  json, setJson, record, choose, source, busy, run, onSimulate, cases, caseName, setCaseName,
  onSaveCase, onRemoveCase, onLoadCase, onSelectTrace, onOpenNode, onClose, sandbox, crmOnly,
}: {
  json: string; setJson: (value: string) => void; record?: RecordChoice; choose: (record?: RecordChoice) => void; source: string;
  busy: boolean; run: RunState; onSimulate: () => void; cases: { name: string; sample: string }[];
  caseName: string; setCaseName: (value: string) => void; onSaveCase: () => void; onRemoveCase: (name: string) => void;
  onLoadCase: (sample: string) => void; onSelectTrace: (id: string) => void; onOpenNode?: (id: string) => void;
  onClose: () => void; sandbox: boolean; crmOnly: boolean;
}) {
  const { trace } = run;
  // Follow the run until a step is picked; it ends on the last step, which is
  // the failing one if the test failed.
  const [picked, setPicked] = useState<{ trace: RunState['trace']; index: number }>();
  const selected = picked?.trace === trace ? picked.index : trace.length - 1;
  const current = trace[selected];
  const failed = current && stepTone(current) === 'failed';
  const active = run.active ? run.nodes[run.active] : undefined;
  let outputPretty = '';
  if (current?.output) {
    try { outputPretty = JSON.stringify(JSON.parse(current.output), null, 2); } catch { outputPretty = current.output; }
  }
  return <section className="flex h-64 shrink-0 flex-col border-t border-[var(--border-card)] bg-[var(--bg-card)] text-xs" data-testid="workflow-run-console">
    <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border-card)] px-3 py-1.5">
      <strong>Execution console</strong>
      <span className="text-[10px] opacity-55">Simulated · no sends or CRM writes</span>
      <span className="ml-auto text-[10px] opacity-60">{record ? `${source} · ${record.label || record.id}` : 'Using test JSON'}</span>
      <button type="button" className="rounded p-1 hover:bg-indigo-500/10" aria-label="Close test console" onClick={onClose}><X size={13} /></button>
    </header>
    <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="min-h-0 space-y-2 overflow-auto border-b border-[var(--border-card)] p-2 md:border-b-0 md:border-r">
        {record ? <p>CRM record: <strong>{record.label || record.id}</strong> <button type="button" className="text-indigo-500" onClick={() => choose()}>Use test JSON</button></p>
          : <textarea aria-label="Test JSON" rows={5} className={`${textareaClass} font-mono text-[11px]`} value={json} onChange={(event) => setJson(event.target.value)} placeholder='{"client":"Example"}' />}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" icon={<Play size={12} />} disabled={busy} onClick={onSimulate}>{busy ? 'Simulating…' : record ? 'Simulate CRM record' : 'Simulate JSON'}</Button>
        </div>
        {!record && <p className="text-[10px] opacity-55">Use <code>changes.{'<nodeId>'}</code> with a wait node to change fields later. Child workflows use <code>outputs.{'<nodeId>'}</code>.{!crmOnly && sandbox ? ' Sandbox AI uses ai.<nodeId>.' : ''}</p>}
        <details className="rounded-lg border border-[var(--border-card)] p-2">
          <summary className="cursor-pointer font-semibold">Saved test cases {cases.length ? `(${cases.length})` : ''}</summary>
          <div className="mt-2 space-y-2">
            <div className="flex gap-1"><input aria-label="Test case name" className={inputClass} placeholder="Case name" value={caseName} onChange={(event) => setCaseName(event.target.value)} />
              <Button size="sm" variant="secondary" disabled={busy || !caseName.trim()} onClick={onSaveCase}>Save</Button></div>
            {!cases.length && <p className="opacity-60">No saved cases yet. Save the draft to store reusable test data.</p>}
            {cases.map((item) => <div key={item.name} className="flex items-center gap-2">
              <button type="button" className="mr-auto truncate text-indigo-500" onClick={() => onLoadCase(item.sample)}>{item.name}</button>
              <button type="button" className="text-rose-500" aria-label={`Delete ${item.name}`} onClick={() => onRemoveCase(item.name)}>Remove</button>
            </div>)}
          </div>
        </details>
      </div>
      <div className="grid min-h-0 grid-cols-1 overflow-hidden sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="min-h-0 overflow-auto border-b border-[var(--border-card)] p-1.5 sm:border-b-0 sm:border-r">
          {!trace.length && !active ? <div className="flex h-full flex-col items-center justify-center gap-1 p-3 text-center opacity-55">
            <strong>No execution yet</strong><p className="text-[10px]">Run the simulation to inspect each step. Nothing is sent or written.</p>
          </div> : <>{trace.map((step, index) => <button type="button" key={`${step.id}-${index}`}
            className={`flex w-full items-start gap-1.5 rounded-lg px-2 py-1.5 text-left ${selected === index ? 'bg-indigo-500/10' : 'hover:bg-indigo-500/5'}`}
            onClick={() => { setPicked({ trace, index }); onSelectTrace(step.id); }}>
            {stepIcons[stepTone(step)]}
            <span className="min-w-0"><strong className="block truncate">{labels[step.kind] || step.kind} · {step.id.slice(0, 8)}</strong>
              <span className="block truncate text-[10px] opacity-65">{step.result}</span></span>
          </button>)}
          {active && <p role="status" className="flex items-center gap-1.5 px-2 py-1.5 text-indigo-500"><Loader2 size={13} className="animate-spin" />{labels[active.kind || ''] || active.kind} · running</p>}
          </>}
        </div>
        <div className="min-h-0 overflow-auto p-2">
          {!current ? <p className="opacity-55">Select a step to see its result.</p> : <>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <strong>{labels[current.kind] || current.kind}</strong>
              <span className="text-[10px] opacity-60">{new Date(current.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</span>
              {onOpenNode && <button type="button" className="ml-auto text-indigo-500" onClick={() => onOpenNode(current.id)}>Open node</button>}
            </div>
            <p className={`mb-2 break-words rounded-lg p-2 ${failed ? 'bg-rose-500/10 text-rose-600 dark:text-rose-300' : 'bg-teal-500/10'}`}>{current.result}</p>
            {current.iteration && <p className="text-[10px] opacity-60">Iteration {current.iteration}</p>}
            {outputPretty && <details open><summary className="cursor-pointer text-[11px] font-medium">Output data</summary>
              <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2 text-[10px]">{outputPretty}</pre>
            </details>}
            <p className="mt-2 text-[10px] opacity-55">Branch: {current.port || '—'}{current.outcome ? ` · outcome: ${current.outcome}` : ''}</p>
          </>}
        </div>
      </div>
    </div>
  </section>;
}
