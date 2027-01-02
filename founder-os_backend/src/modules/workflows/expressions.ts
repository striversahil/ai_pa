import { requireInput as check } from '../ap-flow/messaging/pure';
import { format, getPath, interpolate } from './expression-eval';
import { parseExpression, variablePaths } from './expression-codec';
import { typedFieldKeys } from './typed-values';
import { inputNames,recordFree } from './inputs';
import type { Data, Graph, Step } from './engine';

export { format, getPath, interpolate, resolveExpression, resolveFieldSelection } from './expression-eval';
export type { ExpressionResolution, ResolveOptions, VariableResolution, VariableState } from './expression-eval';
export { formatVariable, parseExpression, parseVariable, serializeExpression, variablePart } from './expression-codec';
export type { ExpressionPart, ExpressionVariable, ParsedExpression } from './expression-codec';

export function namedOutputs(n: Step, data: Data) {
  return Object.fromEntries((n.outputs || []).map((o: Data) => {
    const value = interpolate(o.value, data);
    if (o.type === 'json') {
      try { return [o.name, JSON.parse(value)]; } catch { throw new Error(`Invalid JSON for ${o.name}`); }
    }
    return [o.name, ['numeric', 'boolean'].includes(o.type) ? format(value, o.type) : value];
  }));
}

export function templates(n: Step): string[] {
  const rules = (rows: Data[]): string[] => rows.flatMap((r) => r.rules ? rules(r.rules) : [r.value]);
  const texts = [n.body, n.subject, n.title, n.prompt, n.reminder, n.breach, n.escalation, n.employeePath, n.taskId,
    n.toField, n.phoneField, ...typedFieldKeys().map((key) => n[key]), ...Object.values(n.fields || {}),
    ...(n.outputs || []).map((o: Data) => o.value), ...(n.inputs || []).map((o: Data) => o.value),
    ...rules(n.rules || []), ...rules(n.skipRules || [])];
  return [...new Set(texts.filter((s) => typeof s === 'string' && (/{{|}}/.test(s))))];
}

export const nodeOutputs: Record<string, string[]> = {
  task: ['id', 'body', 'title', 'status', 'employee', 'assigneeId', 'dueAt', 'created', 'entityId', 'entityType', 'receipt', 'meta'],
  notify: ['id', 'body', 'title', 'employee', 'port', 'receipt', 'meta'], sla: ['due', 'alerts', 'done', 'ackDue', 'status'],
  search: ['records', 'count', 'truncated'], filter: ['records', 'count', 'skipped'], merge: ['records', 'count', 'port'], aggregate: ['records', 'count'],
  wait: ['due'], foreach: ['item', 'index', 'records', 'count', 'succeeded', 'failed', 'skipped', 'total', 'truncated'],
  send_event: ['event', 'started'], condition: ['port'], transition: ['id', 'status', 'previous'], router: ['ports', 'branches'], switch: ['ports'],
};

export function validateReferences(g: Graph, n: Step) {
  const upstream = new Set<string>();
  function visit(id: string) {
    for (const edge of g.edges) if (edge.to === id && !upstream.has(edge.from)) {
      upstream.add(edge.from); visit(edge.from);
      if (edge.port === 'done' && g.nodes.some((s) => s.id === edge.from && s.kind === 'router')) {
        const branch = (from: string) => {
          for (const e of g.edges) if (e.from === from && e.port !== 'done' && !upstream.has(e.to)) {
            upstream.add(e.to); branch(e.to);
          }
        };
        branch(edge.from);
      }
    }
  }
  visit(n.id);
  const label = n.label || n.kind;
  const start = g.nodes.find((s) => s.kind === 'trigger')!;
  const checkPath = (path: string) => {
    const typed = /^(?:\$json\.)?input\.(\w+)/.exec(path)?.[1];
    check(!typed || !recordFree(start) || inputNames(start).includes(typed), `${label}: the trigger does not ask for “${typed}”`);
    const [, id, field] = /^(?:\$json\.)?nodes\.([\w-]+)(?:\.([\w-]+))?/.exec(path) || [];
    if (!id) return;
    const source = g.nodes.find((s) => s.id === id);
    check(source && upstream.has(id), `${label}: node ${id} is missing or not upstream (${path})`);
    const keys = source.kind === 'set_output' ? source.outputs?.map((o: Data) => o.name) : nodeOutputs[source.kind];
    check(!keys || !field || keys.includes(field), `${label}: unknown output ${path}`);
  };
  for (const text of templates(n)) {
    const parsed = parseExpression(text);
    check(parsed.valid, `${label}: ${parsed.errors[0] || 'invalid expression'}`);
    for (const part of parsed.parts) {
      if (part.type !== 'variable') continue;
      variablePaths(part).forEach(checkPath);
    }
  }
  function fields(rows: Data[]) {
    for (const r of rows) if (r.rules) fields(r.rules); else if (r.field) checkPath(r.field);
  }
  fields(n.rules || []); fields(n.skipRules || []);
  for (const key of [n.items, n.left, n.right, n.anchor, n.toField, n.phoneField]) if (key) checkPath(key);
}

export function outputVars(values: Data) {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => ['output.' + k, v]));
}

// Only expose this node's result, never the entire accumulated execution state.
export function snapshot(nodes: Data | undefined, n: Step, output: Data) {
  return { ...nodes, [n.id]: output };
}

export type Loop = {
  node: string; items: Data[]; index: number; body: string; done: string; visited?: string[];
  routes?: string[]; ports?: string[]; parent?: Data; collect?: string; results?: Data[];
  errors?: string; outcome?: string; succeeded?: number; failed?: number; skipped?: number;
};
export function enterLoop(n: Step, items: Data[], state: Data, body: string, done: string, skipped = 0): Loop {
  return {
    node: n.id, items, index: 0, body, done, collect: n.collect, results: [], succeeded: 0, failed: 0, skipped,
    errors: n.errorPolicy === 'continue' ? 'continue' : 'stop',
    parent: { item: state.item, index: state.index, records: state.records },
  };
}
export function finishItem(loop: Loop, state: Data, failure?: string) {
  const results = loop.results ??= [];
  const failed = failure !== undefined;
  if (failed) loop.failed = (loop.failed || 0) + 1; else loop.succeeded = (loop.succeeded || 0) + 1;
  if (loop.routes) {
    results.push({ route: loop.ports?.[loop.index] || '', to: loop.routes[loop.index], status: failed ? 'failed' : loop.outcome || 'complete', ...(failed ? { error: failure } : {}) });
    loop.outcome = undefined;
    loop.index++;
    const done = loop.index >= loop.routes.length;
    const patch: Data = done ? { nodes: { ...state.nodes, [loop.node]: { ports: loop.ports || [], branches: results } } } : {};
    return { id: done ? loop.done : loop.routes[loop.index], done, patch };
  }
  const entry: Data = { index: loop.index, ok: !failed };
  if (loop.collect || failed) entry.item = loop.items[loop.index];
  if (failed) entry.error = failure;
  else if (loop.collect) {
    const value = getPath(state, loop.collect);
    check(value !== undefined, `Missing loop output ${loop.collect}`);
    entry.value = value;
  }
  results.push(entry);
  if (loop.index + 1 < loop.items.length) return { id: loop.body, done: false, patch: nextItem(loop, state.nodes) };
  const patch: Data = { ...loop.parent };
  const summary = { records: results, count: results.length, succeeded: loop.succeeded || 0, failed: loop.failed || 0, skipped: loop.skipped || 0 };
  if (loop.collect) patch.records = results;
  patch.nodes = { ...state.nodes, [loop.node]: summary };
  return { id: loop.done, done: true, patch };
}
export function nextItem(loop: Loop, nodes: Data | undefined) {
  // A branch skipped in iteration N must not see the value from N-1.
  const remaining = { ...nodes };
  for (const id of loop.visited || []) delete remaining[id];
  loop.visited = [];
  const index = ++loop.index, item = loop.items[index];
  const progress = { item, index, total: loop.items.length, succeeded: loop.succeeded || 0, failed: loop.failed || 0, skipped: loop.skipped || 0 };
  return { item, index, ...(nodes ? { nodes: { ...remaining, [loop.node]: progress } } : {}) };
}
