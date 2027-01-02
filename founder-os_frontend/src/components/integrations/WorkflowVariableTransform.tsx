"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import { parseExpression, parseVariable, rewriteVariableAt, updateVariableAt } from '@/integrations/workflow-expression';
import { isCallText } from '@/integrations/workflow-methods';
import type { PreviewVariable } from '@/integrations/useWorkflowPreview';
import type { PickerField } from './WorkflowVisualContext';
import { useSuggest } from './WorkflowSuggest';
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

/** The text between {{ and }}, with suggestions after every dot. */
function ExpressionInput({ inner, fields, result, change }: {
  inner: string; fields: PickerField[]; result?: PreviewVariable; change: (inner: string) => void;
}) {
  const [text, setText] = useState(inner);
  const input = useRef<HTMLInputElement>(null), caret = useRef<number | null>(null), sent = useRef(inner);
  // Follow outside edits, but never replace what is being typed.
  useEffect(() => { if (inner !== sent.current) { sent.current = inner; setText(inner); } }, [inner]);
  useEffect(() => {
    if (caret.current === null) return;
    input.current?.focus(); input.current?.setSelectionRange(caret.current, caret.current); caret.current = null;
  }, [text]);
  const problem = /[{}]/.test(text) ? 'Leave out { and } here.' : parseVariable(text).error;
  function write(next: string) {
    setText(next);
    if (!/[{}]/.test(next) && parseVariable(next).valid) { sent.current = next; change(next); }
  }
  const assist = useSuggest(fields, (item, from, to) => { caret.current = from + item.caret; write(text.slice(0, from) + item.insert + text.slice(to)); });
  return <div className="space-y-1">
    <label className="block" htmlFor="workflow-expression">Expression</label>
    <div className="relative">
      <input id="workflow-expression" ref={input} spellCheck={false} autoComplete="off" className={`${inputClass} font-mono`} value={text} placeholder="client.trim().toUpperCase()"
        onChange={(event) => { write(event.target.value); assist.update(event.target.value.slice(0, event.target.selectionStart ?? undefined)); }}
        onBlur={assist.close} onKeyDown={(event) => { if (!assist.onKeyDown(event) && event.key === 'Enter') event.preventDefault(); }} />
      {assist.list}
    </div>
    {problem ? <p role="status" className="text-[10px] text-amber-700 dark:text-amber-200">{problem.replace(/^Invalid expression: /, '')}</p>
      : result && result.raw === `{{${text}}}` ? <p aria-live="polite" className={`break-words text-[11px] ${result.state === 'invalid' ? 'text-rose-600 dark:text-rose-300' : 'text-teal-700 dark:text-teal-300'}`}>
        {result.state === 'resolved' ? `Result · ${result.value || '(empty)'}` : result.reason}</p>
        : <p className="text-[10px] opacity-60">Type a dot after the field to see what you can do with it.</p>}
  </div>;
}

export function WorkflowVariableTransform({ source, index, change, onClose, fields, result }: {
  source: string; index: number; change: (next: string) => void; onClose: () => void; fields: PickerField[]; result?: PreviewVariable;
}) {
  const parsed = useMemo(() => parseExpression(source), [source]);
  const variable = parsed.parts.filter((part) => part.type === 'variable')[index];
  const operations = variable && variable.type === 'variable' ? variable.operations : [];
  const fallbackOp = operations.find((op) => op.startsWith('default:') || op.startsWith('coalesce:'));
  const calls = operations.filter(isCallText);
  const pipeline = operations.filter((op) => op !== fallbackOp && !isCallText(op));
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
    const ops = [...calls, ...(nextFallback.trim() ? [`default:${nextFallback.trim()}`] : []), ...nextPipeline.map((op) => op.trim()).filter(Boolean)];
    change(updateVariableAt(source, index, { operations: ops }));
  };
  return <div className="space-y-2 rounded-xl border border-indigo-500/30 bg-[var(--bg-card)] p-2 text-xs shadow-sm" aria-label="Variable settings">
    <div className="flex items-center justify-between gap-2">
      <strong className="break-all">Configure {variable.path}</strong>
      <button type="button" className="text-indigo-500" onClick={onClose}>Close</button>
    </div>
    <ExpressionInput inner={variable.raw.slice(2, -2)} fields={fields} result={result} change={(inner) => change(rewriteVariableAt(source, index, inner))} />
    <details className="space-y-2" open={pipeline.length > 0 || !!fallbackOp}><summary className="cursor-pointer text-indigo-500">Ready-made formats and fallback</summary>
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
    </details>
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1"><input type="checkbox" checked={variable.optional} onChange={(event) => change(updateVariableAt(source, index, { optional: event.target.checked }))} /> Allow empty value</label>
      <button type="button" className="ml-auto text-rose-500" onClick={() => { setFallbackText(''); setAdvanced(''); setSelection(''); change(updateVariableAt(source, index, { operations: [] })); }}>Clear transformations</button>
    </div>
  </div>;
}
