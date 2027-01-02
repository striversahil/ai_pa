// The "What happens next?" panel: shelves of steps and triggers, its search, and
// how a picked step joins the workflow.
import { labels, makeStep, ports, type Graph, type Library, type Step } from './workflows';
import { arrivalTriggers, eventTriggers, linkedTriggers, manualTriggers, recordTriggers, scheduleTriggers, timedTriggers, whatsappTrigger, type TriggerChoice } from './workflow-triggers';

/** Picking an entry adds a step (`kind`), changes the trigger, or opens another shelf. */
export type Entry = { key: string; title: string; text: string; icon: string; words?: string;
  kind?: string; config?: Partial<Step>; trigger?: Partial<Step>; shelf?: Shelf };
export type Shelf = { key: string; title: string; text: string; icon: string; sections: { title: string; entries: Entry[] }[] };
export const MESSAGING = ['whatsapp', 'campaign', 'email'];

const step = (kind: string, title: string, text: string, words = '', config?: Partial<Step>, key = kind): Entry => ({ key, kind, title, text, words, config, icon: kind });
const ai = (operation: string, title: string, text: string) => step('ai', title, text, 'model gpt', { operation, label: title }, `ai-${operation}`);

function stepShelves(): Shelf[] {
  return [
    { key: 'apflow', title: 'WhatsApp & email', text: 'Message customers through your AP Flow connection', icon: 'whatsapp', sections: [
      { title: 'WhatsApp', entries: [
        step('whatsapp', 'Send WhatsApp template', 'Send an approved template to one customer', 'ap flow apflow message quotation payment dispatch'),
        step('campaign', 'Start WhatsApp campaign', 'Add the customer to a marketing campaign', 'ap flow apflow marketing broadcast bulk')] },
      { title: 'Email', entries: [step('email', 'Send email', 'Email the customer through AP Flow', 'ap flow apflow mail campaign')] }] },
    { key: 'ai', title: 'AI', text: 'Sort, read, summarize or write text', icon: 'ai', sections: [{ title: 'AI steps', entries: [
      ai('classify', 'Classify text', 'Sort text into the labels you list'), ai('extract', 'Extract details', 'Pull named values out of a message'),
      ai('summarize', 'Summarize', 'Shorten long text'), ai('decide', 'Decide', 'Choose one of your options'), ai('draft', 'Draft a message', 'Write text for a person to check')] }] },
    { key: 'crm', title: 'Action in the CRM', text: 'Find or fill records, create tasks and notify people', icon: 'search', sections: [
      { title: 'Records', entries: [step('search', 'Find CRM records', 'Look up quotations, customers, orders and more', 'get list lookup query'), step('update', 'Fill CRM field', 'Fill an empty field on a customer or lead', 'edit set write')] },
      { title: 'People and tasks', entries: [step('task', 'Create task', 'Give someone a task with a due time', 'todo assign'), step('notify', 'Notify employee', 'Send a notification inside the CRM', 'alert message notification'),
        step('transition', 'Change task status', 'Move a task to another status', 'done complete close'), step('sla', 'Task SLA', 'Remind, flag a breach and escalate', 'reminder breach escalation deadline')] }] },
    { key: 'data', title: 'Data transformation', text: 'Filter, group or combine data', icon: 'filter', sections: [
      { title: 'Add or remove items', entries: [step('filter', 'Filter records', 'Keep only the records matching a condition', 'remove')] },
      { title: 'Combine items', entries: [step('aggregate', 'Group & total', 'Count and sum records by a field', 'aggregate summarize sum count'), step('merge', 'Merge', 'Bring branches or two lists together', 'join combine')] },
      { title: 'Values', entries: [step('set_output', 'Set output', 'Name values for later steps or a parent workflow', 'edit fields set variable')] }] },
    { key: 'flow', title: 'Flow', text: 'Branch, loop, wait or run another workflow', icon: 'condition', sections: [
      { title: 'Popular', entries: [step('condition', 'If / else', 'Send the run down one of two branches', 'branch true false'), step('foreach', 'For each item', 'Repeat steps for every record', 'loop over items batch'),
        step('wait', 'Wait', 'Pause for some time or until a date', 'delay sleep')] },
      { title: 'Other', entries: [step('switch', 'Switch', 'First matching route wins', 'branch route'), step('router', 'Router', 'Run every matching route', 'branch route'), step('wait_event', 'Wait until condition', 'Pause until a field changes, with a time limit', 'delay event'),
        step('run_workflow', 'Run workflow', 'Call another published workflow', 'execute sub-workflow child'), step('send_event', 'Send custom event', 'Start every workflow that listens for your event', 'emit trigger signal'), step('stop', 'End', 'Finish this path', 'stop')] }] },
    { key: 'review', title: 'Human review', text: 'Ask for approval before continuing', icon: 'approval', sections: [{ title: 'Approval', entries: [step('approval', 'Wait for approval', 'Pause until the owner account approves', 'human review confirm')] }] },
  ];
}
const asEntry = (shelf: Shelf): Entry => ({ key: `open-${shelf.key}`, title: shelf.title, text: shelf.text, icon: shelf.icon, shelf });

export function triggerShelf(library: Library): Shelf {
  const pick = (c: TriggerChoice): Entry => c;
  const group = (key: string, title: string, text: string, icon: string, sections: Shelf['sections']) => asEntry({ key, title, text, icon, sections });
  const events = eventTriggers(library);
  return { key: 'trigger', title: 'What triggers this workflow?', text: 'A trigger is the step that starts your workflow', icon: 'trigger', sections: [{ title: '', entries: [
    ...manualTriggers().map(pick),
    group('on-record', 'On a CRM event', 'Runs when a record is created, updated or changes stage', 'record', recordTriggers(library)),
    group('on-schedule', 'On a schedule', 'Runs once at each set time, or for each matching record', 'schedule', [{ title: 'Once each time', entries: timedTriggers().map(pick) }, { title: 'For each matching record', entries: scheduleTriggers(library).map(pick) }]),
    ...arrivalTriggers().map(pick),
    ...linkedTriggers().map(pick),
    ...(library.fields.inbox ? [pick(whatsappTrigger)] : []),
    ...(events.length ? [group('on-event', 'On another business event', 'Runs on recorded events such as a task becoming overdue', 'event', events)] : []),
  ] }] };
}
/** The first page. People without full access cannot change how a workflow starts. */
export function mainShelf(library: Library, source: string): Shelf {
  const hidden = (k?: string) => (source === 'work' && k === 'task') || (library.root === false && ['run_workflow', 'send_event'].includes(k || ''));
  const shelves = stepShelves().map(s => ({ ...s, sections: s.sections.map(x => ({ ...x, entries: x.entries.filter(e => !hidden(e.kind)) })) }));
  return { key: 'main', title: 'What happens next?', text: '', icon: 'add', sections: [{ title: '', entries: [...shelves.map(asEntry), step('note', 'Sticky note', 'Write a note on the canvas', 'comment')] },
    ...(library.root === false ? [] : [{ title: '', entries: [{ ...asEntry(triggerShelf(library)), title: 'Change trigger', text: 'Choose what starts this workflow. Each workflow has one trigger' }] }])] };
}

const leaves = (shelf: Shelf): Entry[] => shelf.sections.flatMap(s => s.entries.flatMap(e => e.shelf ? leaves(e.shelf) : [e]));
export const findEntry = (shelf: Shelf, key: string) => leaves(shelf).find(e => e.key === key);
/** Every word must match. Names rank above descriptions. */
export function searchShelf(shelf: Shelf, query: string): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const score = (e: Entry) => {
    const title = e.title.toLowerCase(), all = `${title} ${e.text} ${e.words || ''} ${labels[e.kind || ''] || ''}`.toLowerCase();
    if (!words.every(w => all.includes(w))) return 0;
    if (words.length > 1 && title.includes(words.join(' '))) return 4;
    return title.startsWith(words[0]) ? 3 : words.every(w => title.includes(w)) ? 2 : 1;
  };
  return leaves(shelf).map((e, i) => ({ e, i, s: score(e) })).filter(x => x.s).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.e);
}

export type Spot = { from: string; port: string };
/** Outputs with nothing after them yet, by step. */
export function openPorts(graph: Graph): Record<string, string> {
  const used = new Set(graph.edges.map(e => `${e.from}:${e.port}`));
  return Object.fromEntries(graph.nodes.map(n => [n.id, ports(n.kind).filter(p => !used.has(`${n.id}:${p}`)).join(',')]));
}
/** Where a step added without a chosen spot belongs: after the selected step, if it has a free output. */
export function spotAfter(graph: Graph, selection: string[]): Spot | undefined {
  const from = selection.length === 1 ? selection[0] : graph.nodes.length === 1 ? graph.nodes[0].id : '';
  const port = openPorts(graph)[from]?.split(',')[0];
  return port ? { from, port } : undefined;
}
export function addAfter(graph: Graph, { from, port }: Spot, node: Step): Graph {
  const before = graph.nodes.find(n => n.id === from);
  if (!before || node.kind === 'note') return { ...graph, nodes: [...graph.nodes, node] };
  const list = ports(before.kind), lane = (list.indexOf(port) - (list.length - 1) / 2) * 170;
  let y = before.y + lane;
  const x = before.x + 240;
  while (graph.nodes.some(n => Math.abs(n.x - x) < 150 && Math.abs(n.y - y) < 130)) y += 170;
  return { ...graph, nodes: [...graph.nodes, { ...node, x, y }], edges: [...graph.edges.filter(e => e.from !== from || e.port !== port), { from, port, to: node.id }] };
}
export const entryStep = (entry: Entry, x: number, y: number): Step => ({ ...makeStep(entry.kind!, crypto.randomUUID(), x, y), ...entry.config });
/** Messaging steps need a connection; use the first one rather than leaving it blank. */
export const withConnection = (graph: Graph, accounts: string[]): Graph => !graph.account && accounts.length && graph.nodes.some(n => MESSAGING.includes(n.kind)) ? { ...graph, account: accounts[0] } : graph;
