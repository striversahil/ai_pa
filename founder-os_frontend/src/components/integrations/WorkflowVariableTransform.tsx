"use client";
import { useEffect, useMemo, useState } from 'react';
import { parseExpression, updateVariableAt } from '@/integrations/workflow-expression';
import { inputClass, selectClass } from './gateway-ui';

const TRANSFORMS: [string, string][] = [
  ['', 'No transformation'],
  ['upper', 'Uppercase'],
  ['lower', 'Lowercase'],
  ['capitalize', 'Capitalize'],
  ['trim', 'Trim spaces'],
  ['date', 'Format as date'],
  ['number', 'Format as number'],
  ['numeric', 'Convert to number'],
  ['boolean', 'Convert to true/false'],
  ['add:1', 'Add 1'],
  ['subtract:1', 'Subtract 1'],
  ['days:1', 'Add 1 day'],
  ['weekdays:1', 'Add 1 business day'],
];

export function WorkflowVariableTransform({ source, index, change, onClose }: {
  source: string; index: number; change: (next: string) => void; onClose: () => void;
}) {
  const parsed = useMemo(() => parseExpression(source), [source]);
  const variable = parsed.parts.filter((part) => part.type === 'variable')[index];
  const operations = variable && variable.type === 'variable' ? variable.operations : [];
  const fallbackOp = operations.find((op) => op.startsWith('default:') || op.startsWith('coalesce:'));
  const pipeline = operations.filter((op) => op !== fallbackOp);
  const standard = pipeline.length === 1 && TRANSFORMS.some(([value]) => value === pipeline[0]);
  const selectValue = pipeline.length === 0 ? '' : standard ? pipeline[0] : '__custom';
  const [fallbackText, setFallbackText] = useState(fallbackOp?.replace(/^(default|coalesce):/, '') || '');
  const [advanced, setAdvanced] = useState(pipeline.join(' | '));
  const [selection, setSelection] = useState(selectValue);
  useEffect(() => {
    setFallbackText(fallbackOp?.replace(/^(default|coalesce):/, '') || '');
    setAdvanced(pipeline.join(' | '));
    setSelection(pipeline.length === 0 ? '' : standard ? pipeline[0] : '__custom');
  }, [variable?.raw]);
  if (!variable || variable.type !== 'variable') return null;

  const update = (nextFallback: string, nextPipeline: string[]) => {
    const ops = [...(nextFallback.trim() ? [`default:${nextFallback.trim()}`] : []), ...nextPipeline.map((op) => op.trim()).filter(Boolean)];
    change(updateVariableAt(source, index, { operations: ops }));
  };
  return <div className="space-y-2 rounded-xl border border-indigo-500/30 bg-[var(--bg-card)] p-2 text-xs shadow-sm" aria-label="Variable settings">
    <div className="flex items-center justify-between gap-2">
      <strong className="break-all">Configure {variable.path}</strong>
      <button type="button" className="text-indigo-500" onClick={onClose}>Close</button>
    </div>
    <label className="block space-y-1">Transformation
      <select className={selectClass} value={selection} onChange={(event) => {
        const value = event.target.value;
        setSelection(value);
        if (value === '__custom') return;
        setAdvanced(value || '');
        update(fallbackText, value ? [value] : []);
      }}>
        {TRANSFORMS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        <option value="__custom">Custom pipeline</option>
      </select>
    </label>
    <label className="block space-y-1">If empty or missing, use
      <input className={inputClass} placeholder="Fallback value (optional)" value={fallbackText}
        onChange={(event) => { setFallbackText(event.target.value); update(event.target.value, pipeline); }} />
    </label>
    <div className="space-y-1">
      <label className="block space-y-1">Transformation pipeline
        <input className={inputClass} placeholder="e.g. upper | trim | truncate:60" value={advanced}
          onChange={(event) => setAdvanced(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); setSelection('__custom'); update(fallbackText, advanced.split('|')); } }} />
      </label>
      <button type="button" className="rounded bg-indigo-500/10 px-2 py-1 text-indigo-500" onClick={() => { setSelection('__custom'); update(fallbackText, advanced.split('|')); }}>Apply pipeline</button>
      <p className="text-[10px] opacity-60">Separate operations with |. Example: upper | trim | truncate:60.</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1"><input type="checkbox" checked={variable.optional} onChange={(event) => change(updateVariableAt(source, index, { optional: event.target.checked }))} /> Allow empty value</label>
      <button type="button" className="ml-auto text-rose-500" onClick={() => { setFallbackText(''); setAdvanced(''); setSelection(''); change(updateVariableAt(source, index, { operations: [] })); }}>Clear transformations</button>
    </div>
    <p className="break-all rounded-lg bg-[var(--bg-input)] p-1.5 text-[10px] opacity-70">Expression: <code>{variable.raw}</code></p>
  </div>;
}
