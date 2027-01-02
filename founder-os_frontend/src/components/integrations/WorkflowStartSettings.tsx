"use client";
import { useEffect, useState } from 'react';
import { ExternalLink, FlaskConical, Radio, RefreshCw } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { useLiveQuery } from '@/hooks/useLiveData';
import type { Step } from '@/integrations/workflows';
import { startFields, triggerTitle } from '@/integrations/workflow-triggers';
import { changeHook, EVENTS_HOOK, formPath, fullUrl, getHook, mergeSample } from '@/integrations/workflow-starts';
import { fmtIstDateTime as ist } from '@/lib/format';
import type { Patch } from './WorkflowConditions';
import { StartFieldsEditor } from './WorkflowStartFields';
import { FormView } from './WorkflowForm';
import { CopyButton, inputClass, textareaClass } from './gateway-ui';

/** What trigger settings need from the builder: the saved workflow, who is editing, and a way to test. */
export type Starting = { id?: string; owner: boolean; sandbox: boolean; test: (input: Record<string, string>) => void };
type Props = { n: Step; patch: Patch; starting?: Starting };

/** Settings of a trigger that needs no CRM record: manual, webhook or form. */
export function StartSettings(props: Props) {
  if (props.n.mode === 'webhook') return <WebhookSettings {...props} />;
  if (props.n.mode === 'form') return <FormSettings {...props} />;
  if (props.n.mode === 'called') return <CalledSettings {...props} />;
  if (props.n.mode === 'custom') return <CustomSettings {...props} />;
  return <><p><strong>{triggerTitle(props.n)}</strong> · starts from the Run button and needs no CRM record.</p><StartFieldsEditor n={props.n} patch={props.patch} /></>;
}
const Address = ({ label, url }: { label: string; url: string }) => <div className="space-y-1"><span className="font-semibold">{label}</span>
  <div className="flex items-center gap-2"><input readOnly aria-label={label} className={`${inputClass} font-mono`} value={url} onFocus={e => e.target.select()} /><CopyButton value={url} /></div></div>;

/** Mounted only while a test call is awaited, so nothing is polled otherwise. */
function Waiting({ refresh }: { refresh: () => void }) {
  useEffect(() => { const timer = setInterval(refresh, 2000); return () => clearInterval(timer); }, [refresh]);
  return <span role="status" className="flex items-center gap-1.5 text-emerald-600"><Radio size={14} className="animate-pulse" aria-hidden /> Listening for one call, for up to 2 minutes…</span>;
}

function WebhookSettings({ n, patch, starting }: Props) {
  const id = starting?.id, owner = !!starting?.owner;
  const live = useLiveQuery(() => id && owner ? getHook(id) : Promise.resolve(null), { events: ['integrations'], deps: [id, owner] });
  const [busy, lock] = useState(false), [error, warn] = useState('');
  const hook = live.data, sample = hook?.sample;
  async function act(op: Parameters<typeof changeHook>[1]) {
    if (!id) return;
    lock(true); warn('');
    try { live.setData(await changeHook(id, op)); } catch (e) { warn(e instanceof Error ? e.message : 'Could not change the address'); } finally { lock(false); }
  }
  const signed = { valid: 'correctly signed', invalid: 'signed with the wrong secret', missing: 'not signed' };
  return <div className="space-y-4">
    <p><strong>On webhook call</strong> · another system sends a <code>POST</code> request with JSON to your private address and the workflow starts at once.</p>
    {!owner ? <p className="rounded-lg bg-[var(--bg-input)] p-2.5">Only the owner account can see the address and activate this workflow.</p>
      : !id ? <p className="rounded-lg bg-amber-500/10 p-2.5">Save the draft first. Its private address then appears here.</p>
      : !hook ? <Button size="sm" disabled={busy || live.loading} onClick={() => void act('create')}>{live.loading ? 'Loading…' : 'Create private address'}</Button>
      : <>
        <Address label="Live address" url={fullUrl(hook.path)} />
        <p className="opacity-70">Works once this workflow is published{starting?.sandbox ? ' to the sandbox' : ''}. Anyone with the address can start it, so share it only with the sending system. {hook.lastCall && `Last call: ${ist(hook.lastCall)} IST.`}</p>
        <button type="button" disabled={busy} className="inline-flex items-center gap-1 text-rose-500" onClick={() => { if (window.confirm('Replace the address and signing secret? The current ones stop working at once.')) void act('rotate'); }}><RefreshCw size={12} /> Replace address</button>
        <div className="space-y-2.5 rounded-lg border border-[var(--border-card)] p-3">
          <Address label="Test address" url={fullUrl(hook.testPath)} />
          <div className="flex flex-wrap items-center gap-3">
            {hook.listening ? <><Waiting refresh={live.refresh} /><button type="button" disabled={busy} className="text-rose-500" onClick={() => void act('stop')}>Stop</button></>
              : <Button size="sm" variant="secondary" icon={<Radio size={13} />} disabled={busy} onClick={() => void act('listen')}>Listen for a test call</Button>}
          </div>
          {sample && <div className="space-y-2"><p role="status"><strong>Call received</strong> · {signed[sample.signature]}</p>
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2 text-[11px]">{JSON.stringify(sample.body, null, 2)}</pre>
            <Button size="sm" onClick={() => patch({ accepts: mergeSample(startFields(n), sample.body) })}>Use these values as fields</Button></div>}
          <p className="opacity-70">A test call does not start the workflow. It shows what arrived, so you can choose the values to use.</p>
        </div>
        <label className="flex! items-center gap-1.5 space-y-0!"><input type="checkbox" checked={!!n.signed} onChange={e => patch({ signed: e.target.checked || undefined })} /> Require a signature</label>
        {!!n.signed && <><Address label="Signing secret" url={hook.secret} /><p className="opacity-70">The sender puts the HMAC-SHA256 of the exact body in an <code>X-Signature</code> header. Calls without it are refused.</p></>}
      </>}
    {!!(error || live.error) && <p role="alert" className="rounded-lg bg-rose-500/10 p-2.5 text-rose-600 dark:text-rose-300">{error || String(live.error)}</p>}
    <StartFieldsEditor n={n} patch={patch} />
    <label>Event ID path (optional)<input className={inputClass} placeholder="order.id" value={String(n.eventPath || '')} onChange={e => patch({ eventPath: e.target.value || undefined })} /></label>
    <p className="opacity-70">Two calls with the same event ID start the workflow once. An <code>Idempotency-Key</code> header does the same.</p>
  </div>;
}

/** Fill in the trigger's fields and run the draft on the canvas with them. */
function TestValues({ n, starting, button, title, text = '', submit = 'Run test', examples }: { n: Step; starting?: Starting; button: string; title: string; text?: string; submit?: string; examples?: boolean }) {
  const [testing, open] = useState(false), fields = startFields(n).filter(f => f.name);
  const [initial, fill] = useState<Record<string, string>>({});
  if (!starting) return null;
  return <><Button size="sm" variant="secondary" icon={<FlaskConical size={13} />} onClick={() => { if (fields.length) { fill(examples ? Object.fromEntries(fields.map(f => [f.name, String(f.example ?? '')])) : {}); open(true); } else starting.test({}); }}>{button}</Button>
    {testing && <Modal title="Test" onClose={() => open(false)}><div className="p-5"><FormView initial={initial} note="Test: these values run the workflow on the canvas. Nothing is sent or saved."
      form={{ title, text, button: submit, fields }} send={async input => { open(false); starting.test(input); }} /></div></Modal>}</>;
}
function CalledSettings({ n, patch, starting }: Props) {
  return <div className="space-y-4">
    <p><strong>When called by another workflow</strong> · publish this workflow, then add a <strong>Run workflow</strong> step in another one and choose it.</p>
    <StartFieldsEditor n={n} patch={patch} />
    <TestValues n={n} starting={starting} examples button="Test with sample values" title="Sample values" />
    <p className="opacity-70">To hand results back, add a <strong>Set output</strong> step. The other workflow reads them as <code>{'{{output.name}}'}</code>.</p>
  </div>;
}
function CustomSettings({ n, patch, starting }: Props) {
  const name = String(n.eventName || ''), sample = Object.fromEntries(startFields(n).filter(f => f.name).map(f => [f.name, f.example || '…']));
  return <div className="space-y-4">
    <p><strong>On a custom event</strong> · runs each time an event with this name is sent. Several workflows can listen for the same event.</p>
    <label>Event name<input className={inputClass} placeholder="order.paid" value={name} onChange={e => patch({ eventName: e.target.value.trim().toLowerCase() })} /></label>
    <StartFieldsEditor n={n} patch={patch} />
    <TestValues n={n} starting={starting} examples button="Test with a sample event" title={name || 'Sample event'} />
    <div className="space-y-2.5 rounded-lg border border-[var(--border-card)] p-3"><strong className="block">Ways to send it</strong>
      <p>From a workflow: add a <strong>Send custom event</strong> step.</p>
      {starting?.owner ? <EventAddress body={JSON.stringify({ event: name || 'order.paid', id: 'unique-id', data: sample }, null, 2)} /> : <p className="opacity-70">Only the owner account can activate this workflow or send the event from another system.</p>}</div>
  </div>;
}
/** One private address receives every custom event. */
function EventAddress({ body }: { body: string }) {
  const live = useLiveQuery(() => getHook(EVENTS_HOOK), { events: ['integrations'], deps: [] }), [busy, lock] = useState(false), [error, warn] = useState('');
  async function act(op: 'create' | 'rotate') {
    lock(true); warn('');
    try { live.setData(await changeHook(EVENTS_HOOK, op)); } catch (e) { warn(e instanceof Error ? e.message : 'Could not change the address'); } finally { lock(false); }
  }
  return <>
    {live.data ? <><Address label="From another system: event address" url={fullUrl(live.data.path)} />
      <pre className="overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2 text-[11px]">{body}</pre>
      <p className="opacity-70">Send this as a <code>POST</code> request. Every custom event uses the same address, so share it only with systems you trust. A repeated <code>id</code> runs once.</p>
      <button type="button" disabled={busy} className="inline-flex items-center gap-1 text-rose-500" onClick={() => { if (window.confirm('Replace the event address? Every system using the current one stops working at once.')) void act('rotate'); }}><RefreshCw size={12} /> Replace address</button></>
      : <Button size="sm" variant="secondary" disabled={busy || live.loading} onClick={() => void act('create')}>{live.loading ? 'Loading…' : 'Create address for other systems'}</Button>}
    {!!(error || live.error) && <p role="alert" className="rounded-lg bg-rose-500/10 p-2.5 text-rose-600 dark:text-rose-300">{error || String(live.error)}</p>}
  </>;
}
function FormSettings({ n, patch, starting }: Props) {
  const id = starting?.id;
  const text = (key: string, label: string, placeholder: string, long = false) => {
    const shared = { placeholder, value: String(n[key] || ''), onChange: (e: { target: { value: string } }) => patch({ [key]: e.target.value }) };
    return <label>{label}{long ? <textarea className={`${textareaClass} font-sans!`} rows={2} {...shared} /> : <input className={inputClass} {...shared} />}</label>;
  };
  return <div className="space-y-4">
    <p><strong>On form submission</strong> · people signed in to the CRM fill in your form and the workflow starts at once.</p>
    {text('formTitle', 'Form title', 'Site visit request')}{text('formText', 'Description (optional)', 'What this form is for', true)}
    <StartFieldsEditor n={n} patch={patch} />
    <p className="opacity-70">Steps can also use <code>{'{{input.submittedBy}}'}</code>, the name of the person who sent it.</p>
    <div className="grid grid-cols-2 gap-2">{text('formButton', 'Button text', 'Submit')}{text('formDone', 'Message after sending', 'Your answers were sent.')}</div>
    <TestValues n={n} starting={starting} button="Open test form" title={String(n.formTitle || 'Untitled form')} text={String(n.formText || '')} submit={String(n.formButton || '')} />
    {id ? <><Address label="Form address" url={fullUrl(formPath(id))} />
      <p className="opacity-70">Works once this workflow is published. <a className="inline-flex items-center gap-1 text-indigo-500" href={formPath(id)} target="_blank" rel="noreferrer">Open the live form <ExternalLink size={11} /></a></p></>
      : <p className="rounded-lg bg-amber-500/10 p-2.5">Save the draft first. The form’s address then appears here.</p>}
  </div>;
}
