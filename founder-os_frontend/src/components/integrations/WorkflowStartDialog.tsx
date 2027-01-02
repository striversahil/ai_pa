"use client";
import { useState } from 'react';
import { Play } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { useLiveQuery } from '@/hooks/useLiveData';
import { command, getDraft, getRun, type Library, type ListRow } from '@/integrations/workflows';
import { recordFree, startFields } from '@/integrations/workflow-triggers';
import { sendEvent } from '@/integrations/workflow-starts';
import type { RecordChoice } from '@/integrations/useWorkflowPreview';
import { StartInput } from './WorkflowStartFields';
import { WorkflowRecordPicker } from './WorkflowRecordPicker';
import { inputClass } from './gateway-ui';

/** Start the published version by hand, or send the event it listens for, asking for whatever its trigger needs. */
export function WorkflowStartDialog({ row, library, close, started }: { row: ListRow; library: Library; close: () => void; started: (run: ListRow) => void }) {
  const live = useLiveQuery(() => getDraft(row.id, String(row.live)), { events: [], deps: [row.id, row.live] });
  const [values, set] = useState<Record<string, string>>({}), [record, choose] = useState<RecordChoice>();
  const [busy, lock] = useState(false), [error, warn] = useState('');
  const trigger = live.data?.graph.nodes.find(n => n.kind === 'trigger');
  const event = trigger?.mode === 'custom' ? String(trigger.eventName) : '';
  const fields = startFields(trigger), needsRecord = !!trigger && !recordFree(trigger.source);
  async function start() {
    lock(true); warn('');
    try {
      const input = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
      const { runId } = event ? await sendEvent(event, input) : await command('manual', { id: row.id, revision: row.revision, ref: record?.id, input });
      const run = runId ? await getRun(runId) : undefined;
      if (run) started(run); else close();
    } catch (e) { warn(e instanceof Error ? e.message : 'Could not start the workflow'); lock(false); }
  }
  return <Modal title={event ? `Send ${event}` : `Run ${row.name}`} onClose={() => { if (!busy) close(); }}>
    <form className="space-y-4 p-4 text-xs text-[var(--text-primary)]" onSubmit={e => { e.preventDefault(); void start(); }}>
      <p className={library.sandbox ? 'rounded-lg bg-amber-500/10 p-2.5' : 'opacity-70'}>{library.sandbox
        ? 'Sandbox run: every step runs for real, but messages, tasks and CRM changes are only recorded.'
        : `Runs live version ${row.live}. Messages, tasks and CRM changes really happen.`}</p>
      {event && <p>Starts every live workflow that listens for <strong>{event}</strong>, not only this one.</p>}
      {!!live.error && <p role="alert" className="text-rose-500">{String(live.error)}</p>}
      {!trigger && !live.error && <p className="opacity-60">Loading…</p>}
      {needsRecord && <div className="space-y-1"><strong>CRM record</strong>
        {record ? <p>{record.label || record.id} <button type="button" className="text-indigo-500" onClick={() => choose(undefined)}>Change</button></p>
          : library.root !== false ? <WorkflowRecordPicker source={trigger.source!} choose={choose} />
            : <input aria-label="CRM record ID" className={inputClass} placeholder="CRM record ID" onBlur={e => { const id = e.target.value.trim(); if (id) choose({ source: trigger.source!, id, label: id }); }} />}</div>}
      {fields.map(f => <div key={f.name} className="space-y-1"><label htmlFor={`start-${f.name}`} className="font-semibold">{f.label || f.name}{f.required && <span className="text-rose-500"> *</span>}</label>
        <StartInput id={`start-${f.name}`} field={f} value={values[f.name] || ''} change={v => set({ ...values, [f.name]: v })} /></div>)}
      {error && <p role="alert" className="rounded-lg bg-rose-500/10 p-2.5 text-rose-600 dark:text-rose-300">{error}</p>}
      <div className="flex justify-end gap-2"><Button size="sm" variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
        <Button size="sm" type="submit" icon={<Play size={13} />} disabled={busy || !trigger || (needsRecord && !record)}>{busy ? 'Running…' : event ? 'Send event' : 'Run now'}</Button></div>
    </form>
  </Modal>;
}
