import { requireInput as check } from '../ap-flow/messaging/pure';
import { current, search } from './records';
import { resolveExpression, simulation, trigger, validate, type Data, type Graph, type RunEvent, type Step, type Trace } from './engine';
import { templates } from './expressions';
import { resolveRecipient } from './people';
import { calendarData } from './calendar';
import { collectSecretStrings, isSecretPath, maskPreviewData, maskText, SECRET_MASK } from './preview-mask';

function valueType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'number' : 'decimal';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'string') return 'text';
  return 'object';
}

function mapping(n: Step, input: Data, graph: Graph) {
  const secrets = collectSecretStrings(input);
  const values = new Map<string, { value: string; type: string; masked?: boolean }>();
  function visit(path: string, value: unknown, depth = 0) {
    if (depth > 8 || values.size >= 500) return;
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        if (!path && ['now', 'changes', 'timeoutChanges', 'outputs', 'ai'].includes(k)) continue;
        if (!/^[\w.-]+$/.test(k)) continue;
        visit(path ? `${path}.${k}` : k, v, depth + 1);
      }
    } else if (value != null && String(value).trim()) {
      const masked = isSecretPath(path);
      const text = masked ? SECRET_MASK : maskText(String(value).slice(0, 120), secrets);
      values.set(path, { value: text, type: valueType(value), ...(masked ? { masked: true } : {}) });
    }
  }
  const { nodes, records, ...rest } = input;
  // List each node's own fields before expanding the legacy records alias.
  // Keep later nodes visible even when a previous search returned many rows.
  for (const [id, out] of Object.entries(nodes || {})) {
    const record = (out as Data).records;
    visit(`nodes.${id}`, Array.isArray(record) ? { ...out as Data, records: record.slice(0, 1) } : out);
  }
  visit('', rest);
  visit('nodes', nodes);
  if (records) visit('records', records);
  const nodeIds = graph.nodes.map((node) => node.id);
  const rendered = templates(n).map((text) => {
    const result = resolveExpression(text, input, { nodeIds, maskPaths: true });
    const variables = result.variables.map((variable) => ({
      ...variable,
      value: maskText(variable.value, secrets),
      ...(variable.reason ? { reason: maskText(variable.reason, secrets) } : {}),
    }));
    const base = { text, status: result.status, variables };
    if (result.status !== 'resolved') {
      return { ...base, error: maskText(result.error || 'Invalid expression', secrets) };
    }
    return { ...base, value: maskText(result.value, secrets) };
  });
  return { fields: Array.from(values, ([path, item]) => ({ path, ...item })), rendered };
}

// The same owner-only test command powers inline previews and whole-draft tests.
// Stop before the configured node so incomplete downstream branches are editable.
export async function testDraft(db: any, input: Data, now: Date, emit?: (event: RunEvent) => void) {
  const graph: Graph = input.graph, until = String(input.previewNode || ''), ref = String(input.ref || '');
  validate(graph, false);
  const start = trigger(graph);
  const selected = graph.nodes.find((n) => n.id === until);
  check(!until || selected, 'Select a node to preview');
  const row = ref ? await current(db, start, ref, now.toISOString(), now) : null;
  check(!ref || row, 'CRM record no longer available');
  const sample = row ? { [start.source]: row, now: now.toISOString(), input: input.sample?.input } : input.sample;
  check(sample && typeof sample === 'object' && !Array.isArray(sample), 'Provide a JSON object or choose a CRM record');
  const started = Date.now(), sampleSecrets = collectSecretStrings(sample);
  // Run simulations on redacted inputs so even transformed secrets can never
  // reach trace/output fields. The real runner remains untouched.
  const safeSample = maskPreviewData(sample) as Data;
  const report = emit && !until ? (event: RunEvent) =>
    emit(event.type === 'finished' ? { ...event, step: maskPreviewData(event.step, sampleSecrets) as Trace } : event) : undefined;
  const walk = simulation(graph, safeSample, until, !!ref, input.testNode === true, report);
  let reads = 0;
  const lookup = async ({ node, now: at, state }: { node: Step; now: Date; state: Data }) => {
    check(++reads <= 10, 'Preview exceeded 10 lookups. Use a smaller sample.');
    if (node.kind !== 'search') {
      const employee = await resolveRecipient({ DB: db }, node, state);
      const headId = node.headAfter ? await resolveRecipient({ DB: db }, { ...node, recipient: 'head' }, state) : undefined;
      return { employee, headId, ...await calendarData(db, node, state) };
    }
    check(Number.isInteger(node.limit) && node.limit >= 1 && node.limit <= 50, 'Choose a search limit from 1 to 50');
    return search(db, node, at, state);
  };
  let result;
  try {
    result = walk.next();
    while (!result.done) {
      let reply: Data | undefined, problem: unknown;
      try { reply = await lookup(result.value); } catch (e) { if (until) throw e; problem = e; }
      // A failed lookup belongs to the step that asked for it.
      result = problem ? walk.throw(problem) : walk.next(reply!);
    }
  } catch (e: any) {
    // Plain requests still refuse; a live run keeps the steps it completed.
    if (!emit || until || !e?.trace?.length) throw e;
    return maskPreviewData({ trace: e.trace, sends: 0, failure: { node: e.node, message: String(e.message) } }, sampleSecrets);
  }
  const { trace, input: bindings } = result.value;
  if (selected) {
    const last = trace.at(-1);
    check(bindings, `Preview cannot reach this node. Check its connections and conditions.${last ? ' Last step: ' + last.result : ''}`);
    if (input.testNode) {
      const secrets = collectSecretStrings(bindings);
      return {
        input: maskPreviewData(bindings, secrets),
        output: maskPreviewData(result.value.output, secrets),
        step: maskPreviewData({ ...last, duration: Math.max(0, Date.now() - started) }, secrets),
        sends: 0,
      };
    }
    return { preview: mapping(selected, bindings, graph) };
  }
  const last = trace.at(-1);
  const failure = last?.port === 'error' ? { failure: { node: last.id, message: last.result } } : {};
  return maskPreviewData({ trace, sends: 0, ...failure }, sampleSecrets);
}
