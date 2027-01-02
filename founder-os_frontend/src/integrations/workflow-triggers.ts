// What can start a workflow, in words people pick from. Only starts that really
// run are offered here.
// mirror: founder-os_backend/src/modules/workflows/inputs.ts (start fields)
import { makeStep, type Graph, type Library, type Step } from './workflows';

export type StartField = { name: string; label?: string; type?: string; required?: boolean; example?: string;
  /** Webhook only: where the value sits in the body. */ path?: string; /** Choices, separated by commas. */ options?: string };
export const START_TYPES = ['text', 'long', 'number', 'date', 'boolean', 'choice'];
/** Started by a call, a person or another workflow, so there is nothing to "check now".
 * mirror: founder-os_backend/src/modules/workflows/inputs.ts STARTED_ELSEWHERE */
export const STARTED_ELSEWHERE = ['webhook', 'form', 'called', 'custom'];
export const TYPE_NAMES: Record<string, string> = { long: 'long text', boolean: 'yes / no', choice: 'list of choices' };
export type TriggerChoice = { key: string; title: string; text: string; icon: string; words?: string; trigger: Partial<Step> };

const RECORDS: Record<string, { one: string; many: string; icon: string }> = {
  quotation: { one: 'quotation', many: 'quotations', icon: 'quotation' }, enquiry: { one: 'enquiry', many: 'enquiries', icon: 'enquiry' },
  customer: { one: 'customer', many: 'customers', icon: 'customer' }, lead: { one: 'lead', many: 'leads', icon: 'lead' },
  order: { one: 'sales order', many: 'sales orders', icon: 'order' }, dispatch: { one: 'dispatch', many: 'dispatches', icon: 'dispatch' },
  work: { one: 'task', many: 'tasks', icon: 'task' }, payments: { one: 'payment balance', many: 'payment balances', icon: 'payments' },
  inbox: { one: 'WhatsApp message', many: 'WhatsApp messages', icon: 'whatsapp' }, event: { one: 'business event', many: 'business events', icon: 'event' },
};
const STAGES: Record<string, string> = { status: 'status', rateStatus: 'rate status', stage: 'stage', pipelineStage: 'pipeline stage', priority: 'priority' };
/** mirror: founder-os_backend/src/modules/workflows/schedule.ts INTERVALS */
export const INTERVALS = [5, 10, 15, 20, 30, 60, 120, 180, 240, 360, 720];
export const everyText = (minutes: number) => minutes < 60 ? `${minutes} minutes` : minutes === 60 ? 'hour' : `${minutes / 60} hours`;
/** Whether moves between values of this field are recorded, so From and To can be used. */
export const hasStageMoves = (library: Library, source?: string, field?: string) => !!library.stages?.[source || '']?.includes(field || '');
export function scheduleText(t: Step): string {
  const times = String(t.times || '').split(',').map(s => s.trim()).filter(Boolean).join(', ');
  if (t.repeat === 'interval') return `Every ${everyText(Number(t.every) || 60)}${t.opens || t.closes ? `, ${t.opens || '00:00'}–${t.closes || '23:59'} IST` : ''}`;
  return t.repeat === 'monthly' ? `Day ${String(t.dates || '').split(',').map(s => s.trim()).join(', ')} at ${times} IST` : `${times} IST`;
}
const article = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const named = (source?: string) => RECORDS[source || ''] || { one: source || 'record', many: `${source || 'record'}s`, icon: 'event' };
export const eventName = (key: string) => capital(key.replace(/[._]+/g, ' '));

export const recordFree = (source?: string) => source === 'input';
export const startFields = (trigger?: Step): StartField[] => Array.isArray(trigger?.accepts) ? trigger.accepts as StartField[] : [];
/** Fields a step can use from the start of the workflow. */
export function sourceFields(library: Library, trigger?: Step): string[] {
  const source = trigger?.source || '';
  return [...(recordFree(source) ? ['slot', 'weekday'] : library.fields[source] || []), ...startFields(trigger).filter(f => f.name).map(f => `input.${f.name}`), ...(trigger?.mode === 'form' ? ['input.submittedBy'] : [])];
}
export const recordName = (ref?: string) => !ref ? '—' : ref.startsWith('input:') ? 'No CRM record' : ref;

export function triggerTitle(t: Step): string {
  const { one, many } = named(t.source);
  if (t.mode === 'schedule') return 'On a schedule';
  if (t.mode === 'webhook') return 'On webhook call';
  if (t.mode === 'form') return 'On form submission';
  if (t.mode === 'called') return 'When called by another workflow';
  if (t.mode === 'custom') return 'On a custom event';
  if (recordFree(t.source)) return 'When run manually';
  if (t.mode === 'manual') return `When run on ${article(one)}`;
  if (t.mode === 'business' || t.mode === 'handover') return t.eventType ? eventName(String(t.eventType)) : 'On a business event';
  if (t.source === 'inbox') return 'When a WhatsApp message arrives';
  if (t.mode === 'changed') {
    const from = String(t.fromValue || '').trim(), to = String(t.toValue || '').trim(), what = `When ${one} ${STAGES[String(t.field)] || t.field}`;
    return from || to ? `${what} moves${from ? ` from ${from}` : ''}${to ? ` to ${to}` : ''}` : `${what} changes`;
  }
  return `When ${article(one)} is ${t.mode || 'created'}`;
}
export function triggerText(t: Step): string {
  if (t.mode === 'schedule') return recordFree(t.source) ? scheduleText(t) : `${scheduleText(t)} · ${named(t.source).many}`;
  if (t.mode === 'form' && t.formTitle) return String(t.formTitle);
  if (t.mode === 'custom') return String(t.eventName || 'Name the event');
  if (recordFree(t.source)) { const n = startFields(t).length; if (t.mode === 'webhook') return n ? `Reads ${n} value${n > 1 ? 's' : ''}` : 'Waits for a call'; if (t.mode === 'called') return n ? `Receives ${n} value${n > 1 ? 's' : ''}` : 'Receives no values'; return n ? `Asks for ${n} field${n > 1 ? 's' : ''}` : 'No CRM record needed'; }
  return capital(named(t.source).many);
}

export const manualTriggers = (): TriggerChoice[] => [
  { key: 'manual', title: 'Trigger manually', text: 'Runs when you click Run. Can ask for values first and needs no CRM record', icon: 'manual', words: 'button click run start', trigger: { source: 'input', mode: 'manual', accepts: [] } },
  { key: 'manual-record', title: 'Run on a CRM record', text: 'Runs when you click Run and choose a quotation, customer, enquiry or other record', icon: 'record', words: 'manual button', trigger: { source: 'quotation', mode: 'manual' } },
];
export const arrivalTriggers = (): TriggerChoice[] => [
  { key: 'webhook', title: 'On webhook call', text: 'Runs when another system calls your private address', icon: 'webhook', words: 'http api url post request external integration', trigger: { source: 'input', mode: 'webhook', accepts: [] } },
  { key: 'form', title: 'On form submission', text: 'Design a form for your team. Runs each time someone sends it', icon: 'form', words: 'survey input questions submit page', trigger: { source: 'input', mode: 'form', accepts: [{ name: 'name', label: 'Name', type: 'text', required: true, example: 'Example Industries' }] } },
];
export const linkedTriggers = (): TriggerChoice[] => [
  { key: 'called', title: 'When called by another workflow', text: 'Runs when a Run workflow step in another workflow calls it, and can hand results back', icon: 'called', words: 'sub-workflow subworkflow child execute', trigger: { source: 'input', mode: 'called', accepts: [] } },
  { key: 'custom', title: 'On a custom event', text: 'Runs when a workflow or another system sends an event you name yourself', icon: 'custom', words: 'custom trigger signal emit own event', trigger: { source: 'input', mode: 'custom', eventName: 'my.event', accepts: [] } },
];
/** Event names live workflows already listen for. */
export const eventNames = (library: Library) => [...new Set(library.workflows.filter(w => w.mode === 'custom' && w.eventName).map(w => w.eventName!))].sort();
export const whatsappTrigger: TriggerChoice = { key: 'inbox', title: 'On WhatsApp message', text: 'Runs when a customer writes to you on WhatsApp through AP Flow', icon: 'whatsapp', words: 'ap flow inbox reply received chat', trigger: { source: 'inbox', mode: 'created' } };

/** Created, updated and stage changes for every CRM record type the server knows. */
export function recordTriggers(library: Library): { title: string; entries: TriggerChoice[] }[] {
  return Object.keys(library.fields).filter(s => RECORDS[s] && !['payments', 'inbox', 'event'].includes(s)).map(source => {
    const { one, icon } = named(source);
    const make = (key: string, title: string, text: string, trigger: Partial<Step>): TriggerChoice => ({ key: `${source}-${key}`, title, text, icon, words: `${one} crm event`, trigger: { source, ...trigger } });
    return { title: capital(named(source).many), entries: [
      make('created', `${capital(one)} created`, `Runs once for each new ${one}`, { mode: 'created' }),
      ...Object.keys(STAGES).filter(f => hasStageMoves(library, source, f)).map(f => make(`changed-${f}`, `${capital(one)} ${STAGES[f]} changed`, `Runs on every change, or only when it moves from one ${STAGES[f]} to another`, { mode: 'changed', field: f })),
      make('updated', `${capital(one)} updated`, `Runs when any detail of ${article(one)} changes`, { mode: 'updated' }),
    ] };
  });
}
/** One run per set time, with no CRM record. */
export const timedTriggers = (): TriggerChoice[] => {
  const make = (key: string, title: string, text: string, trigger: Partial<Step>): TriggerChoice => ({ key, title, text, icon: 'schedule', words: 'time timer daily weekly cron', trigger: { source: 'input', mode: 'schedule', times: '10:00', days: '123456', ...trigger } });
  return [make('timed-times', 'At set times', 'Runs once at each time you choose, on the days you choose', {}),
    make('timed-interval', 'Every few minutes or hours', 'Runs again and again, with optional working hours', { repeat: 'interval', every: 60 }),
    make('timed-monthly', 'On dates of the month', 'Runs on dates such as the 1st and 15th', { repeat: 'monthly', dates: '1' })];
};
export function scheduleTriggers(library: Library): TriggerChoice[] {
  return Object.keys(library.fields).filter(s => RECORDS[s] && !['inbox', 'event'].includes(s)).map(source => {
    const { many, icon } = named(source);
    return { key: `schedule-${source}`, title: `Check ${many}`, icon, text: source === 'payments' ? 'Runs at set times for each customer with an overdue balance' : `Runs at set times for each of the ${many} matching your conditions`,
      words: 'time daily weekly cron', trigger: { source, mode: 'schedule', times: '10:00', days: '123456', ...(source === 'payments' ? { onlyDue: true } : {}) } };
  });
}
export function eventTriggers(library: Library): { title: string; entries: TriggerChoice[] }[] {
  return Object.entries(library.businessEvents || {}).filter(([, keys]) => keys.length).map(([source, keys]) => ({
    title: capital(named(source).many), entries: keys.map(key => ({ key: `event-${source}-${key}`, title: eventName(key), text: key, icon: named(source).icon, trigger: { source, mode: 'business', eventType: key } })) }));
}

/** Swap how a workflow starts, keeping the step's place and its connections. */
export function setTrigger(graph: Graph, trigger: Partial<Step>): Graph {
  return { ...graph, nodes: graph.nodes.map(n => n.kind === 'trigger' ? { ...makeStep('trigger', n.id, n.x, n.y), cap: n.cap ?? 2, ...trigger } as Step : n) };
}
export const blankGraph = (account = ''): Graph => setTrigger({ name: 'New workflow', account, edges: [], nodes: [makeStep('trigger', 'start', 0, 0)] }, manualTriggers()[0].trigger);
