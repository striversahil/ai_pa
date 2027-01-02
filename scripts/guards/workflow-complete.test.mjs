import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';
import { sqliteD1, insertRow } from './_sqlite-d1.mjs';

const mod = await import(await bundleWorkerToFile([
  ['validate,simulate,interpolate,route,simulation','modules/workflows/engine.ts'],
  ['slaTemplates','modules/workflows/templates.ts'],
  ['operate,readPlatform','modules/workflows/platform.ts'],
  ['processWorkflows','modules/workflows/runner.ts'],
  ['command,library','modules/workflows/service.ts'],
  ['routeOps,migrateRule,overdueDigest','modules/workflows/ops.ts'],
  ['initD1','shared/prisma-d1.ts'],
]));
const ui = await import(bundleToFile(join(FRONTEND_SRC, 'integrations/workflows.ts'), { alias: { '@': FRONTEND_SRC } }));
const editor = await import(bundleToFile(join(FRONTEND_SRC, 'integrations/workflow-editor.ts')));
const root = { user: { id: 'root' }, roles: [], isRoot: true };
const req = { page: 1, limit: 50, offset: 0, q: '' };

function setup() {
  const { sql, db } = sqliteD1(['core_log','core_quote','core_action','core_action_event','core_customer','core_notification',
    'core_domain_event','HumanResourcesMember','HumanResourcesSalaryTemplate','HumanResourcesShift','auth_user','auth_role',
    'hlp_event_rule','hlp_event_rule_action','hlp_ingested_data','auth_user_role','hlp_task_metadata','hlp_log_coverage','hlp_resolution_queue']);
  for (const file of ['0305_apflow_workflows','0306_workflow_advanced','0308_workflow_platform','0309_workflow_operations','0310_workflow_enterprise'])
    sql.exec(readFileSync(join(BACKEND_DIR, 'migrations', file + '.sql'), 'utf8'));
  const batch = db.batch;
  db.batch = items => items.every(s => s.q.startsWith('SELECT')) ? Promise.all(items.map(s => s.all())) : batch(items);
  const env = { DB: db };
  mod.initD1(env);
  for (const id of ['manager','employee']) insertRow(sql, 'HumanResourcesMember', { id, name: id, active: 1, deleted: 0 });
  return { sql, db, env };
}

test('extended safe expressions handle fallback, conditionals, dates, arrays and typed values', () => {
  const data = {
    client: 'Aster Works', empty: '', quotes: [{ total: '100', status: 'sent' }, { total: '250', status: 'sent' }, { total: '50', status: 'draft' }],
    due: '2027-01-04T10:00:00+05:30', ok: false,
  };
  assert.equal(mod.interpolate('{{empty | default:Company}}', data), 'Company');
  assert.equal(mod.interpolate('{{missing? | default:none}}', data), 'none');
  assert.equal(mod.interpolate('{{client | equals:aster works | if:yes:no}}', data), 'yes');
  assert.equal(mod.interpolate('{{due | weekdays:3 | date}}', data), '2027-01-07');
  assert.equal(mod.interpolate('{{quotes | where:status=sent | sum:total | add:10}}', data), '360');
  assert.equal(mod.interpolate('{{quotes | where:status=sent | avg:total}}', data), '175');
  assert.equal(mod.interpolate('{{quotes | where:status=sent | pluck:total | join: +}}', data), '100 +250');
  assert.equal(mod.interpolate('{{client | upper | replace:ASTER:Client}}', data), 'Client WORKS');
  assert.equal(mod.interpolate('{{ok | boolean}}', data), 'false');
  assert.throws(() => mod.interpolate('{{missing}}', data), /Missing field/);
});

test('curated workflow templates validate and cover the full SLA template library', () => {
  const templates = mod.slaTemplates();
  assert.ok(templates.length >= 13);
  const names = templates.map(t => t.name);
  for (const expected of ['Basic task deadline','Acknowledgement SLA','Completion SLA','High-priority task','Quotation follow-up','Procurement sourcing','Customer response','Dispatch commitment','Approval pending','Overdue payment follow-up','Inactive task','Department queue','Daily overdue digest'])
    assert.ok(names.includes(expected), expected);
  for (const t of templates) assert.doesNotThrow(() => mod.validate(t.graph), t.name);
  const client = ui.templateLibrary('');
  assert.deepEqual(client.map(t => t.name), names);
  for (const t of client) assert.doesNotThrow(() => mod.validate(t.graph), t.name);
  const ack = templates.find(t => t.name === 'Acknowledgement SLA').graph.nodes.find(n => n.kind === 'sla');
  assert.equal(ack.ackMinutes, 15);
});

test('merge combine and multi-field aggregation preserve typed values', () => {
  const graph = { name: 'Merge', account: '', nodes: [
    { id: 't', kind: 'trigger', x: 0, y: 0, source: 'quotation', mode: 'manual' },
    { id: 'a', kind: 'search', x: 200, y: 0, source: 'customer', limit: 10, rules: [] },
    { id: 'b', kind: 'search', x: 400, y: 0, source: 'customer', limit: 10, rules: [] },
    { id: 'm', kind: 'merge', x: 600, y: 0, mode: 'combine', left: 'nodes.a.records', right: 'nodes.b.records', duplicate: 'rename', fields: { id: '', total: '' } },
    { id: 'set', kind: 'set_output', x: 800, y: 0, outputs: [{ name: 'first', value: '{{nodes.m.records.0.id}}' }, { name: 'total', value: '{{nodes.m.records.0.total}}' }, { name: 'right', value: '{{nodes.m.records.0.right_total}}' }] },
    { id: 'end', kind: 'stop', x: 1000, y: 0 },
  ], edges: [{ from: 't', port: 'next', to: 'a' }, { from: 'a', port: 'next', to: 'b' }, { from: 'b', port: 'next', to: 'm' }, { from: 'm', port: 'next', to: 'set' }, { from: 'set', port: 'next', to: 'end' }] };
  assert.doesNotThrow(() => mod.validate(graph));
  const result = mod.simulate(graph, { records: { a: [{ id: 'q1', total: '120' }], b: [{ id: 'q2', total: '80' }] } });
  assert.ok(result.trace.some(s => s.id === 'm' && s.result.startsWith('Merged')));
  const agg = mod.simulate({ name: 'Agg', account: '', nodes: [
    { id: 't', kind: 'trigger', x: 0, y: 0, source: 'quotation', mode: 'manual' },
    { id: 'g', kind: 'aggregate', x: 200, y: 0, items: 'records', groupFields: ['status','region'], amountField: 'total' },
    { id: 'set', kind: 'set_output', x: 400, y: 0, outputs: [{ name: 'groups', value: '{{nodes.g.count}}' }, { name: 'max', value: '{{nodes.g.records.0.max}}' }] },
    { id: 'end', kind: 'stop', x: 600, y: 0 },
  ], edges: [{ from: 't', port: 'next', to: 'g' }, { from: 'g', port: 'next', to: 'set' }, { from: 'set', port: 'next', to: 'end' }] }, {
    records: [{ status: 'sent', region: 'North', total: 100 }, { status: 'sent', region: 'North', total: 200 }, { status: 'accepted', region: 'South', total: 50 }],
  });
  assert.ok(agg.trace.some(s => s.id === 'g' && s.result === '2 groups'));
});

test('pinned preview output is reused without changing persistent execution semantics', () => {
  const graph = { name: 'Pinned', account: '', nodes: [
    { id: 't', kind: 'trigger', x: 0, y: 0, source: 'quotation', mode: 'manual' },
    { id: 'task', kind: 'task', x: 200, y: 0, employee: 'employee', body: 'Follow up {{client}}' },
    { id: 'end', kind: 'stop', x: 400, y: 0 },
  ], edges: [{ from: 't', port: 'next', to: 'task' }, { from: 'task', port: 'next', to: 'end' }] };
  const result = mod.simulate(graph, { quotation: { client: 'Aster' }, pinned: { task: { id: 'T-PIN', status: 'OPEN' } } });
  const trace = result.trace.find(s => s.id === 'task');
  assert.equal(trace.result, 'Pinned test data');
});

test('editor clipboard, insert, auto-layout and rename preserve graph references', () => {
  const graph = { name: 'Editor', account: '', nodes: [
    { id: 'start', kind: 'trigger', x: 0, y: 0, source: 'quotation', mode: 'manual' },
    { id: 'a', kind: 'task', x: 200, y: 0, employee: 'e', body: 'A' },
    { id: 'b', kind: 'notify', x: 400, y: 0, employee: 'e', body: '{{nodes.a.body}}' },
    { id: 'end', kind: 'stop', x: 600, y: 0 },
  ], edges: [{ from: 'start', port: 'next', to: 'a' }, { from: 'a', port: 'next', to: 'b' }, { from: 'b', port: 'next', to: 'end' }] };
  const frame = { graph, selection: ['start','a','b','end'] };
  const clip = editor.copySelection(frame);
  assert.equal(clip.nodes.length, 3);
  const pasted = editor.pasteClipboard({ current: frame, past: [], future: [] }, clip);
  assert.equal(pasted.current.graph.nodes.length, 7);
  assert.ok(pasted.current.graph.nodes.filter(n => n.id !== 'start').every(n => n.kind !== 'trigger'));
  const inserted = editor.insertOnEdge(graph, graph.edges[0], { id: 'wait', kind: 'wait', x: 100, y: 0, amount: 1, unit: 'minutes' });
  assert.ok(inserted.edges.some(e => e.from === 'start' && e.to === 'wait'));
  assert.ok(inserted.edges.some(e => e.from === 'wait' && e.to === 'a'));
  const laid = editor.autoLayout(graph);
  assert.ok(laid.nodes.find(n => n.id === 'end').x > laid.nodes.find(n => n.id === 'start').x);
  const renamed = editor.renameNodeId(graph, 'a', 'task_one');
  assert.equal(renamed.nodes.find(n => n.id === 'task_one').id, 'task_one');
  assert.match(renamed.nodes.find(n => n.id === 'b').body, /nodes\.task_one\.body/);
  assert.ok(renamed.edges.some(e => e.from === 'task_one'));
});

test('Ops visual workflow edits drive the single event dispatcher', async () => {
  const { env, sql } = setup();
  const at = new Date('2027-01-04T05:00:00Z');
  insertRow(sql, 'hlp_event_rule', { id: 'rule', version: 1, eventType: 'quote.sent', name: 'Quote sent', priority: 10, enabled: 1,
    conditionJson: JSON.stringify({ all: [{ path: 'changes.status', op: 'eq', value: 'sent' }] }) });
  insertRow(sql, 'hlp_event_rule_action', { id: 'a1', ruleId: 'rule', kind: 'notify', ord: 0,
    paramsJson: JSON.stringify({ employeeIds: ['employee'], title: 'Old title', body: 'Old body {{number}}' }) });
  const converted = await mod.operate(env, root, { action: 'convert', id: 'rule', version: 1 }, at);
  const detail = await mod.readPlatform(env, root, { kind: 'detail', id: converted.id }, req);
  const graph = detail.graph;
  // Change the visual notification title/body and save the draft.
  const notify = graph.nodes.find(n => n.kind === 'notify');
  notify.title = 'New title';
  notify.body = 'Updated body {{number}}';
  const saved = await mod.operate(env, root, { action: 'save', id: converted.id, revision: converted.revision, graph }, at);
  // Move the route into shadow so routeOps evaluates the linked visual draft.
  await mod.operate(env, root, { action: 'shadow', id: 'rule', version: 1, revision: 0 }, at);
  // Simulate the post-cutover live route for this isolated dispatcher test.
  sql.prepare("UPDATE hlp_workflow_ops SET mode='live' WHERE ruleId='rule'").run();
  const legacy = [{ id: 'rule', version: 1, eventType: 'quote.sent', name: 'Quote sent', priority: 10, enabled: true,
    condition: { all: [{ path: 'changes.status', op: 'eq', value: 'sent' }] }, actions: [{ kind: 'notify', params: { employeeIds: ['employee'], title: 'Old title', body: 'Old body {{number}}' } }] }];
  const entry = { id: 'ev1', eventType: 'quote.sent', domain: 'quote', entityType: 'core_quote', entityId: 'q1',
    changes: { status: 'sent' }, payload: { number: 'QT-1' }, actorId: 'employee', createdAt: at.toISOString() };
  const out = await mod.routeOps(env.DB, legacy, entry, legacy, at);
  assert.equal(out[0].actions[0].params.title, 'New title');
  assert.equal(out[0].actions[0].params.body, 'Updated body QT-1');
  assert.ok(saved.revision >= 1);
});

test('SLA compliance counts acknowledgement misses only after the deadline passes', async () => {
  const { env, sql } = setup();
  const graph = ui.starters('').at(-1);
  graph.nodes[1].employee = 'manager';
  graph.nodes[1].ackMinutes = 15;
  const saved = await mod.command(env, 'root', { action: 'save', graph }, new Date('2026-12-20T05:00:00Z'));
  await mod.command(env, 'root', { action: 'publish', ...saved }, new Date('2026-12-20T05:00:00Z'));
  const plus = m => new Date(Date.parse('2026-12-20T05:00:00Z') + m * 60000);
  insertRow(sql, 'core_action', { id: 't', title: 'Review', assigneeId: 'employee', dueAt: plus(120).toISOString(), status: 'OPEN', createdAt: plus(0).toISOString() });
  const ref = sql.prepare("SELECT rowid FROM core_action WHERE id='t'").get().rowid;
  insertRow(sql, 'core_log', { id: 'task-created', domain: 'database', entityType: 'core_action', entityId: `row:${ref}`, action: 'created', createdAt: plus(0).toISOString() });
  await mod.processWorkflows(env, plus(0));
  // The acknowledgement deadline (15 min after creation) is in the past
  // relative to the live clock; processing beyond it records the miss.
  await mod.processWorkflows(env, plus(20));
  const late = await mod.readPlatform(env, root, { kind: 'analytics' }, req);
  assert.equal(late.workflows[0].sla.missedAck, 1);
  assert.equal(late.workflows[0].sla.tracked, 1);
});
