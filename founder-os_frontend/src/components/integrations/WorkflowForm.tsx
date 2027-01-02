"use client";
import { useState } from 'react';
import { CircleCheck, Send } from 'lucide-react';
import { Button } from '@/components/ui';
import { useLiveQuery } from '@/hooks/useLiveData';
import { useUnsavedWork } from '@/hooks/useUnsavedWork';
import { getForm, sendForm, type FormSpec } from '@/integrations/workflow-starts';
import { StartInput } from './WorkflowStartFields';

const NONE: Record<string, string> = {};
/** The form as people see it. The live page and the editor's test form both use it. */
export function FormView({ form, send, note, initial = NONE }: { form: FormSpec; send: (input: Record<string, string>) => Promise<void>; note?: string; initial?: Record<string, string> }) {
  const [values, set] = useState(initial), [busy, lock] = useState(false), [error, warn] = useState('');
  useUnsavedWork('workflow-form', busy || (values !== initial && Object.values(values).some(Boolean)));
  async function submit() {
    const missing = form.fields.find(f => f.required && !values[f.name]?.trim());
    if (missing) { warn(`Enter ${missing.label || missing.name}`); return; }
    lock(true); warn('');
    try { await send(Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''))); }
    catch (e) { warn(e instanceof Error ? e.message : 'Could not send the form'); }
    finally { lock(false); }
  }
  return <form noValidate className="space-y-5 text-sm text-[var(--text-primary)]" onSubmit={e => { e.preventDefault(); void submit(); }}>
    <header className="space-y-1.5"><h1 className="font-heading text-xl font-bold">{form.title}</h1>
      {form.text && <p className="whitespace-pre-line text-[var(--text-secondary)]">{form.text}</p>}</header>
    {note && <p className="rounded-lg bg-amber-500/10 p-2.5 text-xs">{note}</p>}
    {form.fields.map(f => <div key={f.name} className="space-y-1.5"><label htmlFor={`form-${f.name}`} className="block font-semibold">{f.label || f.name}{f.required && <span className="text-rose-500"> *</span>}</label>
      <StartInput id={`form-${f.name}`} field={f} value={values[f.name] || ''} change={v => { warn(''); set(old => ({ ...old, [f.name]: v })); }} /></div>)}
    {error && <p role="alert" className="rounded-lg bg-rose-500/10 p-2.5 text-rose-600 dark:text-rose-300">{error}</p>}
    <Button type="submit" icon={<Send size={14} />} disabled={busy}>{busy ? 'Sending…' : form.button || 'Submit'}</Button>
  </form>;
}

/** /form/<workflow>: open to everyone with CRM access, whatever menus they can see. */
export default function WorkflowFormPage({ id }: { id: string }) {
  const live = useLiveQuery(() => getForm(id), { events: [], deps: [id] });
  const [sent, finish] = useState<string>(), [key, renew] = useState(() => crypto.randomUUID());
  const form = live.data;
  return <main className="flex min-h-screen items-start justify-center p-4 sm:p-10">
    <section className="w-full max-w-xl rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-6 shadow-sm sm:p-8">
      {sent !== undefined ? <div role="status" className="space-y-4 py-6 text-center text-sm text-[var(--text-primary)]">
        <CircleCheck size={40} className="mx-auto text-emerald-600" aria-hidden />
        <p className="whitespace-pre-line text-base font-semibold">{sent || 'Your answers were sent.'}</p>
        <Button size="sm" variant="secondary" onClick={() => { renew(crypto.randomUUID()); finish(undefined); }}>Send another</Button>
      </div> : form ? <FormView key={key} form={form} note={form.sandbox ? 'Sandbox: the workflow runs, but messages, tasks and CRM changes are only recorded.' : undefined}
        send={async input => { finish((await sendForm(id, input, key)).done); }} />
        : <p role={live.error ? 'alert' : undefined} className="py-6 text-center text-sm text-[var(--text-secondary)]">{live.error ? (live.error instanceof Error ? live.error.message : String(live.error)) : 'Loading…'}</p>}
    </section>
  </main>;
}
