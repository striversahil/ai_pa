// What can start a workflow, in words people pick from. Only starts that really
// run are offered here.
// mirror: founder-os_backend/src/modules/workflows/inputs.ts (start fields)
import { makeStep, type Graph, type Library, type Step } from './workflows';

export type StartField = { name: string; label?: string; type?: string; required?: boolean; example?: string };
export const START_TYPES = ['text', 'number', 'date', 'boolean'];
export type TriggerChoice = { key: string; title: string; text: string; icon: string; words?: string; trigger: Partial<Step> };

const RECORDS: Record<string, { one: string; many: string; icon: string }> = {
  quotation: { one: 'quotation', many: 'quotations', icon: 'quotation' }, enquiry: { one: 'enquiry', many: 'enquiries', icon: 'enquiry' },
  customer: { one: 'customer', many: 'customers', icon: 'customer' }, lead: { one: 'lead', many: 'leads', icon: 'lead' },
  order: { one: 'sales order', many: 'sales orders', icon: 'order' }, dispatch: { one: 'dispatch', many: 'dispatches', icon: 'dispatch' },
  work: { one: 'task', many: 'tasks', icon: 'task' }, payments: { one: 'payment balance', many: 'payment balances', icon: 'payments' },
  inbox: { one: 'WhatsApp message', many: 'WhatsApp messages', icon: 'whatsapp' }, event: { one: 'business event', many: 'business events', icon: 'event' },
};
const STAGES: Record<string, string> = { status: 'status', rateStatus: 'rate status', stage: 'stage', pipelineStage: 'pipeline stage', priority: 'priority' };
const article = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const named = (source?: string) => RECORDS[source || ''] || { one: source || 'record', many: `${source || 'record'}s`, icon: 'event' };
export const eventName = (key: string) => capital(key.replace(/[._]+/g, ' '));

export const recordFree = (source?: string) => source === 'input';
export const startFields = (trigger?: Step): StartField[] => Array.isArray(trigger?.accepts) ? trigger.accepts as StartField[] : [];
/** Fields a step can use from the start of the workflow. */
export function sourceFields(library: Library, trigger?: Step): string[] {
  const source = trigger?.source || '';
  return [...(recordFree(source) ? ['slot', 'weekday'] : library.fields[source] || []), ...startFields(trigger).filter(f => f.name).map(f => `input.${f.name}`)];
}
export const recordName = (ref?: string) => !ref ? '—' : ref.startsWith('input:') ? 'No CRM record' : ref;

export function triggerTitle(t: Step): string {
  const { one, many } = named(t.source);
  if (recordFree(t.source)) return 'When run manually';
  if (t.mode === 'manual') return `When run on ${article(one)}`;
  if (t.mode === 'schedule') return 'On a schedule';
  if (t.mode === 'business' || t.mode === 'handover') return t.eventType ? eventName(String(t.eventType)) : 'On a business event';
  if (t.source === 'inbox') return 'When a WhatsApp message arrives';
  if (t.mode === 'changed') return `When ${one} ${STAGES[String(t.field)] || t.field} changes`;
  return `When ${article(one)} is ${t.mode || 'created'}`;
}
export function triggerText(t: Step): string {
  if (recordFree(t.source)) { const n = startFields(t).length; return n ? `Asks for ${n} field${n > 1 ? 's' : ''}` : 'No CRM record needed'; }
  return t.mode === 'schedule' ? `${t.times || ''} IST · ${named(t.source).many}` : capital(named(t.source).many);
}

export const manualTriggers = (): TriggerChoice[] => [
  { key: 'manual', title: 'Trigger manually', text: 'Runs when you click Run. Can ask for values first and needs no CRM record', icon: 'manual', words: 'button click run start', trigger: { source: 'input', mode: 'manual', accepts: [] } },
  { key: 'manual-record', title: 'Run on a CRM record', text: 'Runs when you click Run and choose a quotation, customer, enquiry or other record', icon: 'record', words: 'manual button', trigger: { source: 'quotation', mode: 'manual' } },
];
export const whatsappTrigger: TriggerChoice = { key: 'inbox', title: 'On WhatsApp message', text: 'Runs when a customer writes to you on WhatsApp through AP Flow', icon: 'whatsapp', words: 'ap flow inbox reply received chat', trigger: { source: 'inbox', mode: 'created' } };

/** Created, updated and stage changes for every CRM record type the server knows. */
export function recordTriggers(library: Library): { title: string; entries: TriggerChoice[] }[] {
  return Object.keys(library.fields).filter(s => RECORDS[s] && !['payments', 'inbox', 'event'].includes(s)).map(source => {
    const { one, icon } = named(source), fields = library.fields[source] || [];
    const make = (key: string, title: string, text: string, trigger: Partial<Step>): TriggerChoice => ({ key: `${source}-${key}`, title, text, icon, words: `${one} crm event`, trigger: { source, ...trigger } });
    return { title: capital(named(source).many), entries: [
      make('created', `${capital(one)} created`, `Runs once for each new ${one}`, { mode: 'created' }),
      ...Object.keys(STAGES).filter(f => fields.includes(f)).map(f => make(`changed-${f}`, `${capital(one)} ${STAGES[f]} changed`, `Runs when the ${STAGES[f]} moves to another value`, { mode: 'changed', field: f })),
      make('updated', `${capital(one)} updated`, `Runs when any detail of ${article(one)} changes`, { mode: 'updated' }),
    ] };
  });
}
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
