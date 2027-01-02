"use client";
import { START_TYPES, TYPE_NAMES, startFields, type StartField } from '@/integrations/workflow-triggers';
import type { Step } from '@/integrations/workflows';
import type { Patch } from './WorkflowConditions';
import { inputClass, selectClass, textareaClass } from './gateway-ui';

const HEADINGS: Record<string, string> = { webhook: 'Values to read from the call', form: 'Form fields', called: 'Values it receives', custom: 'Values the event carries' };
/** Trigger settings: what Run or a form asks for, or what a webhook reads from the body. */
export function StartFieldsEditor({ n, patch }: { n: Step; patch: Patch }) {
  const rows = startFields(n), hook = n.mode === 'webhook';
  const set = (next: StartField[]) => patch({ accepts: next });
  const change = (i: number, p: Partial<StartField>) => set(rows.map((r, k) => k === i ? { ...r, ...p } : r));
  return <div className="space-y-2">
    <strong className="block">{HEADINGS[String(n.mode)] || 'Ask for these values when it runs'}</strong>
    <p className="opacity-70">Later steps use them as <code>{'{{input.name}}'}</code>. Examples are used in tests only.</p>
    {rows.map((row, i) => <div key={i} className="space-y-2 rounded-lg border border-[var(--border-card)] p-2.5">
      <div className="grid grid-cols-2 gap-2">
        <label>Name<input className={inputClass} placeholder="customer_name" value={row.name} onChange={e => change(i, { name: e.target.value.replace(/\W/g, '_') })} /></label>
        {hook ? <label>Path in the body<input className={inputClass} placeholder={row.name || 'customer.name'} value={row.path || ''} onChange={e => change(i, { path: e.target.value || undefined })} /></label>
          : <label>{['called', 'custom'].includes(String(n.mode)) ? 'Label' : 'Question'}<input className={inputClass} placeholder="Customer name" value={row.label || ''} onChange={e => change(i, { label: e.target.value })} /></label>}
        <label>Type<select className={selectClass} value={row.type || 'text'} onChange={e => change(i, { type: e.target.value, example: '' })}>{START_TYPES.map(t => <option key={t} value={t}>{TYPE_NAMES[t] || t}</option>)}</select></label>
        <div><span className="mb-1 block">Example for tests</span><StartInput field={row} value={String(row.example ?? '')} change={example => change(i, { example })} /></div>
      </div>
      {row.type === 'choice' && <label>Choices, separated by commas<input className={inputClass} placeholder="New, Repeat" value={row.options || ''} onChange={e => change(i, { options: e.target.value })} /></label>}
      <div className="flex items-center justify-between"><label className="flex! items-center gap-1.5 space-y-0!"><input type="checkbox" checked={!!row.required} onChange={e => change(i, { required: e.target.checked })} /> Required</label>
        <button type="button" className="text-rose-500" onClick={() => set(rows.filter((_, k) => k !== i))}>Remove</button></div>
    </div>)}
    {rows.length < 20 && <button type="button" className="font-semibold text-indigo-500" onClick={() => set([...rows, { name: '', label: '', type: 'text', example: '' }])}>+ Add field</button>}
  </div>;
}

export function StartInput({ field, value, change, id }: { field: StartField; value: string; change: (value: string) => void; id?: string }) {
  const label = field.label || field.name || 'Value';
  if (field.type === 'boolean') return <select id={id} aria-label={label} className={selectClass} value={value} onChange={e => change(e.target.value)}><option value="">Choose</option><option value="true">Yes</option><option value="false">No</option></select>;
  if (field.type === 'choice') return <select id={id} aria-label={label} className={selectClass} value={value} onChange={e => change(e.target.value)}><option value="">Choose</option>{(field.options || '').split(/[,\n]/).map(o => o.trim()).filter((o, i, all) => o && all.indexOf(o) === i).map(o => <option key={o} value={o}>{o}</option>)}</select>;
  if (field.type === 'long') return <textarea id={id} aria-label={label} className={`${textareaClass} font-sans!`} rows={3} value={value} onChange={e => change(e.target.value)} />;
  return <input id={id} aria-label={label} className={inputClass} type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'} step="any" value={value} onChange={e => change(e.target.value)} />;
}
