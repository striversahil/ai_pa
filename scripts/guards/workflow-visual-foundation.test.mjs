import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';
import { sqliteD1 } from './_sqlite-d1.mjs';

const be = await import(await bundleWorkerToFile([
  ['parseExpression,serializeExpression,variablePart,parseVariable','modules/workflows/expression-codec.ts'],
  ['validate,simulate,simulation,resolveExpression,sources,kinds','modules/workflows/engine.ts'],
  ['interpolate','modules/workflows/expressions.ts'],
  ['command,library','modules/workflows/service.ts'],
  ['fieldCatalog,fieldCapability','modules/workflows/input-fields.ts'],
  ['visualEditorEnabled','modules/workflows/flags.ts'],
]));
const fe = await import(bundleToFile(join(FRONTEND_SRC, 'integrations/workflow-expression.ts')));
const fd = await import(bundleToFile(join(FRONTEND_SRC, 'integrations/workflow-data.ts')));

const trigger = { id: 'start', kind: 'trigger', x: 0, y: 0, source: 'quotation', mode: 'manual' };
const stop = { id: 'end', kind: 'stop', x: 400, y: 0 };

test('lossless expression codec round-trips legacy tokens and stays aligned with the frontend parser', () => {
  const samples = [
    'Plain text', 'Hello {{client}}', '{{ client | upper }}',
    'A {{missing? | default:none}} B',
    '{{quotes | where:status=sent | sum:total | add:10}}',
    '{{ nodes.find.records[0].email | lower }}',
  ];
  for (const source of samples) {
    const parsed = be.parseExpression(source);
    assert.equal(parsed.valid, true, source);
    assert.equal(be.serializeExpression(parsed.parts), source);
    assert.deepEqual(parsed.parts, fe.parseExpression(source).parts, source);
    assert.equal(fe.serializeExpression(fe.parseExpression(source).parts), source);
  }
  for (const malformed of ['Hi {{client', 'Hi }}', '{{client}} tail }}']) {
    for (const codec of [be, fe]) {
      const parsed = codec.parseExpression(malformed);
      assert.equal(parsed.valid, false, malformed);
      assert.equal(codec.serializeExpression(parsed.parts), malformed);
    }
  }
  const created = be.variablePart('nodes.find.records.0.email', ['lower']);
  assert.equal(be.serializeExpression([created]), '{{nodes.find.records.0.email | lower}}');
  assert.equal(fe.serializeExpression([fe.variablePart('nodes.find.records.0.email', ['lower'])]), '{{nodes.find.records.0.email | lower}}');
  const ten = '{{client | trim | upper | lower | capitalize | trim | upper | lower | capitalize | trim | upper}}';
  assert.equal(be.parseExpression(ten).valid, true);
  assert.equal(fe.parseExpression(ten).valid, true);
  assert.equal(be.parseExpression(ten.replace('}}', ' | upper}}')).valid, false);
  assert.equal(fe.parseExpression(ten.replace('}}', ' | upper}}')).valid, false);
  assert.equal(be.parseExpression('{{client | explode}}').valid, false);
  assert.equal(fe.parseExpression('{{client | explode}}').valid, false);
  assert.equal(fe.nodeVariablePath('find', 'records.0.email'), 'nodes.find.records.0.email');
  const inserted = fe.insertVariableAt('Hello  from Aster', 'nodes.find.records.0.email', 6);
  assert.equal(inserted, 'Hello {{nodes.find.records.0.email}} from Aster');
  assert.equal(fe.removeVariableAt('Hello {{a}} and {{b}}', 0), 'Hello  and {{b}}');
  assert.equal(fe.updateVariableAt('Hello {{a}}', 0, { operations: ['upper'], optional: true }), 'Hello {{a? | upper}}');
  assert.equal(fe.plainFromTemplate('Hi {{missing? | default:there}}', (v) => v.path), 'Hi missing');
});

test('visual editor data grouping exposes upstream fields, schema placeholders and search', () => {
  const graph = {
    name: 'Data groups', account: '', nodes: [
      { id: 'start', kind: 'trigger', x: 0, y: 0, source: 'quotation', mode: 'manual' },
      { id: 'find', kind: 'search', x: 200, y: 0, source: 'customer', limit: 10, rules: [] },
      { id: 'notify', kind: 'notify', x: 400, y: 0, employee: 'e', body: 'x' },
      { id: 'end', kind: 'stop', x: 600, y: 0 },
    ],
    edges: [{ from: 'start', port: 'next', to: 'find' }, { from: 'find', port: 'next', to: 'notify' }, { from: 'notify', port: 'next', to: 'end' }],
  };
  const upstream = [...fd.upstreamNodeIds(graph, 'notify')].sort();
  assert.deepEqual(upstream, ['find', 'start']);
  const fields = [
    { path: 'client', value: 'Aster', type: 'text' },
    { path: 'nodes.find.records.0.email', value: 'a@b.test', type: 'text' },
    { path: 'nodes.find.records.0.id', value: 'q1', type: 'text' },
    { path: 'nodes.find.count', value: '1', type: 'number' },
  ];
  const groups = fd.buildDataGroups(graph, 'notify', fields, ['client', 'email', 'total'], { search: ['records', 'count', 'truncated'] }, { trigger: 'Start', search: 'Find CRM records' }, 'quotation');
  assert.deepEqual(groups.map((g) => g.id), ['start', 'find']);
  assert.equal(groups[1].status, 'ran');
  assert.ok(groups[1].fields.some((field) => field.key === 'records'));
  const filtered = fd.filterDataGroups(groups, 'email');
  assert.ok(filtered.length >= 1);
  assert.ok(filtered.every((group) => JSON.stringify(group).toLowerCase().includes('email')));
  const unrun = fd.buildDataGroups(graph, 'notify', [{ path: 'client', value: 'Aster' }], ['client'], { search: ['records', 'count', 'truncated'] }, { trigger: 'Start', search: 'Find CRM records' }, 'quotation');
  assert.equal(unrun.find((g) => g.id === 'find').status, 'not_run');
  assert.ok(fd.flattenTree(unrun.find((g) => g.id === 'find').fields).some(({ node }) => node.path === 'nodes.find.records'));
  const object = fd.fieldsObject(fields);
  assert.equal(object.nodes.find.records[0].email, 'a@b.test');
  assert.equal(fd.workflowTestKey(graph, '{}'), fd.workflowTestKey(graph, '{}'));
  assert.notEqual(fd.workflowTestKey(graph, '{}'), fd.workflowTestKey(graph, '{"a":1}'));
});

test('publication validation and runtime interpolation accept the same expression grammar', () => {
  const graph = (body) => ({
    name: 'Expression parity', account: '', nodes: [trigger,
      { id: 'n1', kind: 'notify', x: 200, y: 0, employee: 'employee', body },
      stop], edges: [{ from: 'start', port: 'next', to: 'n1' }, { from: 'n1', port: 'next', to: 'end' }],
  });
  const ten = '{{client | trim | upper | lower | capitalize | trim | upper | lower | capitalize | trim | upper}}';
  assert.doesNotThrow(() => be.validate(graph(ten)));
  assert.equal(typeof be.interpolate(ten, { client: ' aster ' }), 'string');
  assert.doesNotThrow(() => be.validate(graph('Hi {{missing? | default:there}}')));
  assert.equal(be.interpolate('Hi {{missing? | default:there}}', {}), 'Hi there');
  assert.equal(be.interpolate('Hi {{missing?}}', {}), 'Hi ');
  assert.throws(() => be.validate(graph('{{client | explode}}')), /Unknown format/);
  assert.throws(() => be.interpolate('{{client | explode}}', { client: 'x' }), /Unknown format/);
  const eleven = ten.replace('}}', ' | upper}}');
  assert.throws(() => be.validate(graph(eleven)), /Invalid expression/);
  assert.throws(() => be.interpolate(eleven, { client: 'x' }), /Invalid expression/);
});

test('structured variable resolution distinguishes resolved, invalid and unexecuted references', () => {
  const nodeIds = ['start', 'find', 'later'];
  const data = { client: 'Aster', nodes: { find: { records: [{ email: 'a@b.test' }] } } };
  const mixed = be.resolveExpression(
    '{{client}}|{{nodes.find.records.0.email}}|{{nodes.later.value}}|{{nodes.gone.value}}',
    data, { nodeIds },
  );
  assert.equal(mixed.status, 'invalid');
  assert.deepEqual(mixed.variables.map((v) => v.state), ['resolved', 'resolved', 'unavailable', 'invalid']);
  assert.match(mixed.variables[2].reason, /has not run yet/);
  assert.match(mixed.variables[3].reason, /no output|Missing field/);
  const pending = be.resolveExpression('Task {{nodes.later.id}}', data, { nodeIds });
  assert.equal(pending.status, 'unavailable');
  assert.equal(pending.variables[0].state, 'unavailable');
  assert.match(pending.error, /has not run yet/);
  const fallback = be.resolveExpression('{{client | upper}} {{missing? | default:none}}', { client: 'aster' }, { nodeIds });
  assert.equal(fallback.status, 'resolved');
  assert.equal(fallback.value, 'ASTER none');
  assert.equal(fallback.variables.every((v) => v.state === 'resolved'), true);
});

test('preview responses and step results mask sensitive values on the server', async () => {
  const graph = {
    name: 'Secret preview', account: '', nodes: [trigger,
      { id: 'n', kind: 'notify', x: 200, y: 0, employee: 'employee', body: 'Key {{apiKey | upper}} for {{client}}' }, stop],
    edges: [{ from: 'start', port: 'next', to: 'n' }, { from: 'n', port: 'next', to: 'end' }],
  };
  const sample = { quotation: { client: 'Aster', apiKey: 's3cr3t' } };
  const preview = await be.command({}, 'root', { action: 'test', graph, sample, previewNode: 'n' });
  const rendered = preview.preview.rendered[0];
  assert.equal(rendered.status, 'resolved');
  assert.equal(rendered.value, 'Key •••••••• for Aster');
  assert.equal(rendered.variables[0].masked, true);
  assert.equal(preview.preview.fields.find((f) => f.path === 'apiKey').value, '••••••••');
  assert.equal(preview.preview.fields.find((f) => f.path === 'client').value, 'Aster');
  assert.equal(JSON.stringify(preview).includes('s3cr3t'), false);
  const step = await be.command({}, 'root', { action: 'test', graph, sample, previewNode: 'n', testNode: true });
  assert.equal(step.output.body, 'Key •••••••• for Aster');
  assert.equal(JSON.stringify(step).includes('s3cr3t'), false);
  assert.equal(be.interpolate('{{apiKey}}', { apiKey: 's3cr3t' }), 's3cr3t');
});

test('simulation skips disabled nodes and transitions resolve mapped task IDs just like execution', async () => {
  const disabled = {
    name: 'Disabled', account: '', nodes: [trigger,
      { id: 'n', kind: 'notify', x: 200, y: 0, employee: 'employee', body: 'x', disabled: true }, stop],
    edges: [{ from: 'start', port: 'next', to: 'n' }, { from: 'n', port: 'next', to: 'end' }],
  };
  const sim = be.simulate(disabled, { quotation: { client: 'Aster' } });
  const skipped = sim.trace.find((t) => t.id === 'n');
  assert.equal(skipped.outcome, 'skipped');
  assert.equal(skipped.result, 'Disabled · skipped');
  assert.ok(sim.trace.some((t) => t.id === 'end'));
  const transition = {
    name: 'Transition', account: '', nodes: [trigger,
      { id: 'move', kind: 'transition', x: 200, y: 0, taskId: 'T-{{number}}', to: 'DONE', body: 'done' }, stop],
    edges: [{ from: 'start', port: 'next', to: 'move' }, { from: 'move', port: 'next', to: 'end' }],
  };
  const out = await be.command({}, 'root', { action: 'test', graph: transition,
    sample: { quotation: { number: 'QT-1', status: 'sent' } }, previewNode: 'move', testNode: true });
  assert.equal(out.output.id, 'T-QT-1');
  assert.equal(out.output.previous, 'sent');
  assert.equal(out.output.status, 'DONE');
});

test('typed workflow fields accept variables and resolve before simulation and preview', async () => {
  const waitGraph = {
    name: 'Typed wait', account: '', nodes: [trigger,
      { id: 'w', kind: 'wait', x: 200, y: 0, amount: '{{days}}', unit: 'days' }, stop],
    edges: [{ from: 'start', port: 'next', to: 'w' }, { from: 'w', port: 'next', to: 'end' }],
  };
  assert.doesNotThrow(() => be.validate(waitGraph));
  const waitSim = be.simulate(waitGraph, { quotation: { days: 2 }, now: '2027-01-04T05:00:00Z' });
  assert.match(waitSim.trace.find((t) => t.id === 'w').result, /Resume 2027-01-06T05:00:00\.000Z/);
  const taskGraph = {
    name: 'Typed task', account: '', nodes: [trigger,
      { id: 't', kind: 'task', x: 200, y: 0, employee: 'employee', body: 'Follow up', hours: '{{hours}}' }, stop],
    edges: [{ from: 'start', port: 'next', to: 't' }, { from: 't', port: 'next', to: 'end' }],
  };
  const sample = { quotation: { hours: 5 }, now: '2027-01-04T05:00:00Z' };
  const preview = await be.command({}, 'root', { action: 'test', graph: taskGraph, sample, previewNode: 't' });
  assert.equal(preview.preview.rendered.find((r) => r.text === '{{hours}}').value, '5');
  const out = await be.command({}, 'root', { action: 'test', graph: taskGraph, sample, previewNode: 't', testNode: true });
  assert.equal(out.output.dueAt, '2027-01-04T10:00:00.000Z');
  const bad = { ...taskGraph, nodes: taskGraph.nodes.map((n) => n.id === 't' ? { ...n, hours: '{{missing}}' } : n) };
  await assert.rejects(be.command({}, 'root', { action: 'test', graph: bad, sample: { quotation: {} }, previewNode: 't', testNode: true }), /Missing field/);
});

test('node field inventory covers every workflow kind, capability and stable id-based reference', () => {
  const catalog = be.fieldCatalog();
  assert.deepEqual(Object.keys(catalog).sort(), [...be.kinds].sort());
  for (const [kind, fields] of Object.entries(catalog)) {
    const keys = fields.map((field) => field.key);
    assert.equal(new Set(keys).size, keys.length, `${kind} has duplicate fields`);
    for (const field of fields) {
      assert.ok(field.label && field.kind && field.control, `${kind}.${field.key}`);
      assert.ok(Array.isArray(field.modes) && field.modes.length, `${kind}.${field.key}`);
      if (field.capability === 'fixed' || field.capability === 'restricted') assert.deepEqual(field.modes, ['fixed']);
      else assert.deepEqual(field.modes, ['fixed', 'variable']);
    }
  }
  assert.equal(be.fieldCapability('notify', 'body').capability, 'mixed');
  assert.deepEqual(be.fieldCapability('task', 'hours').modes, ['fixed', 'variable']);
  assert.equal(be.fieldCapability('task', 'hours').capability, 'typed');
  assert.equal(be.fieldCapability('trigger', 'source').capability, 'restricted');
  assert.deepEqual(be.fieldCapability('trigger', 'source').modes, ['fixed']);
  assert.ok(be.fieldCapability('email', 'subject'));
  assert.ok(be.fieldCapability('sla', 'ackMinutes'));
  assert.ok(be.fieldCapability('foreach', 'skipRules'));
});

test('visual editor UI is feature-flagged and keeps the legacy builder available when off', () => {
  const builder = readFileSync(join(FRONTEND_SRC, 'components/integrations/WorkflowBuilder.tsx'), 'utf8');
  assert.match(builder, /library\.features\?\.visualEditor===true/);
  assert.match(builder, /WorkflowNodeEditor/);
  assert.match(builder, /WorkflowRunConsole/);
  assert.match(builder, /WorkflowCanvasEdge/);
  assert.match(builder, /\{!visual&&<aside/);
  const field = readFileSync(join(FRONTEND_SRC, 'components/integrations/WorkflowVariableField.tsx'), 'utf8');
  assert.match(field, /useFieldDrop/);
  assert.match(field, /data-variable-index/);
  assert.match(field, /'fixed'/);
  assert.match(field, /'variable'/);
});

test('visual editor flag defaults off, is on only in staging, and library exposes it', async () => {
  assert.equal(be.visualEditorEnabled({}), false);
  assert.equal(be.visualEditorEnabled({ WORKFLOW_VISUAL_EDITOR: 'off' }), false);
  assert.equal(be.visualEditorEnabled({ WORKFLOW_VISUAL_EDITOR: 'true' }), true);
  assert.equal(be.visualEditorEnabled({ WORKFLOW_VISUAL_EDITOR: 'on' }), true);
  assert.equal(be.visualEditorEnabled({ WORKFLOW_VISUAL_EDITOR: 'sometimes' }), false);
  const toml = readFileSync(join(BACKEND_DIR, 'wrangler.toml'), 'utf8');
  assert.match(toml, /\[vars\][\s\S]*?WORKFLOW_VISUAL_EDITOR = "off"[\s\S]*?\[triggers\]/);
  assert.match(toml, /\[env\.staging\.vars\][\s\S]*?WORKFLOW_VISUAL_EDITOR = "on"[\s\S]*?\[env\.staging\.triggers\]/);
  const { db } = sqliteD1(['HumanResourcesMember', 'hlp_workflow', 'hlp_workflow_version', 'hlp_workflow_archive']);
  const env = { DB: db };
  assert.equal((await be.library(env)).features.visualEditor, false);
  assert.equal((await be.library({ ...env, WORKFLOW_VISUAL_EDITOR: 'on' })).features.visualEditor, true);
  assert.ok((await be.library(env)).nodeFields.notify.some((field) => field.key === 'body'));
  assert.ok((await be.library(env)).nodeOutputs.search.includes('records'));
});
