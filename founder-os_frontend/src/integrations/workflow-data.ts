// Pure helpers for the visual node editor's Input pane. They group preview
// fields by upstream node, preserve nested arrays/objects and expose a stable
// field path for drag/drop or the searchable picker.
import type { Graph, Step } from './workflows';

export type PreviewField = { path: string; value?: string; type?: string; masked?: boolean };
export type FieldTreeNode = {
  key: string; label: string; path: string; value?: string; type?: string; masked?: boolean; children: FieldTreeNode[];
};
export type DataGroup = {
  id: string; label: string; kind: string; status: 'ran' | 'not_run'; fields: FieldTreeNode[];
};

export function workflowTestKey(graph: Graph, json: string, recordId = ''): string {
  // Where a step sits on the canvas does not change what it does.
  return graph.nodes.map((node) => `${node.id}:${JSON.stringify({ ...node, x: 0, y: 0 })}`).join('|') + `|${json}|${recordId}`;
}

export function upstreamNodeIds(graph: Graph, nodeId: string): Set<string> {
  const out = new Set<string>();
  const walk = (id: string) => {
    for (const edge of graph.edges) {
      if (edge.to !== id || out.has(edge.from)) continue;
      out.add(edge.from);
      walk(edge.from);
    }
  };
  walk(nodeId);
  return out;
}

function segmentLabel(segment: string): string {
  if (/^\d+$/.test(segment)) return `Item ${Number(segment) + 1}`;
  return segment.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function buildFieldTree(fields: PreviewField[], prefix = ''): FieldTreeNode[] {
  const roots: FieldTreeNode[] = [];
  for (const field of fields) {
    const relative = prefix && field.path.startsWith(prefix) ? field.path.slice(prefix.length).replace(/^\./, '') : field.path;
    const segments = relative.split('.').filter(Boolean);
    if (!segments.length) continue;
    let level = roots;
    let walked = prefix;
    segments.forEach((segment, index) => {
      walked = walked ? `${walked}.${segment}` : segment;
      let node = level.find((item) => item.key === segment);
      if (!node) {
        node = { key: segment, label: segmentLabel(segment), path: walked, children: [] };
        level.push(node);
      }
      if (index === segments.length - 1) {
        node.path = field.path;
        if (field.value !== undefined) node.value = field.value;
        node.type = field.type;
        node.masked = field.masked;
      }
      level = node.children;
    });
  }
  return roots;
}

function schemaFields(node: Step, source: string, triggerFields: string[], nodeOutputs: Record<string, string[]>): string[] {
  if (node.kind === 'trigger') return triggerFields;
  if (node.kind === 'set_output') return (node.outputs || []).map((o: { name: string }) => o.name).filter(Boolean);
  return nodeOutputs[node.kind] || [];
}

export function buildDataGroups(
  graph: Graph, nodeId: string, fields: PreviewField[], triggerFields: string[], nodeOutputs: Record<string, string[]>,
  labels: Record<string, string>, source: string,
): DataGroup[] {
  const upstream = upstreamNodeIds(graph, nodeId);
  const groups: DataGroup[] = [];
  const trigger = graph.nodes.find((node) => node.kind === 'trigger');
  const consume = new Set<string>();
  for (const node of graph.nodes) {
    if (!upstream.has(node.id)) continue;
    const isTrigger = node.kind === 'trigger';
    const prefix = isTrigger ? '' : `nodes.${node.id}.`;
    const actual = fields.filter((field) => {
      if (isTrigger) {
        return !field.path.startsWith('nodes.') && !field.path.startsWith('item.') && !field.path.startsWith('output.')
          && field.path !== 'index' && field.path !== 'now' && field.path !== 'records' && !field.path.includes('.records.');
      }
      return field.path.startsWith(prefix);
    });
    for (const field of actual) consume.add(field.path);
    const schema = schemaFields(node, source, triggerFields, nodeOutputs);
    const known = new Set(actual.map((field) => isTrigger ? field.path : field.path.slice(prefix.length).split('.')[0]));
    const placeholder: PreviewField[] = schema.filter((key) => !known.has(key)).map((key) => ({
      path: isTrigger ? key : `${prefix}${key}`,
    }));
    const tree = buildFieldTree([...actual, ...placeholder], isTrigger ? '' : prefix);
    groups.push({
      id: node.id,
      label: node.label || labels[node.kind] || node.kind,
      kind: node.kind,
      status: actual.length ? 'ran' : 'not_run',
      fields: tree,
    });
  }
  // Legacy aliases and loop/output context remain usable as variables.
  const context = fields.filter((field) => !consume.has(field.path) && !field.path.startsWith('nodes.'));
  const extra = context.filter((field) => field.path.startsWith('item.') || field.path.startsWith('output.')
    || field.path.startsWith('records.') || field.path === 'index' || field.path.startsWith('input.') || field.path.startsWith('ai.'));
  if (extra.length) {
    groups.push({ id: 'context', label: 'Variables and context', kind: 'context', status: 'ran', fields: buildFieldTree(extra) });
  }
  // Fields from the trigger source not consumed above (e.g. disconnected branch).
  if (trigger && !upstream.has(trigger.id)) {
    const actual = fields.filter((field) => !field.path.startsWith('nodes.') && !field.path.startsWith('item.') && !field.path.startsWith('output.'));
    if (actual.length) groups.unshift({ id: trigger.id, label: trigger.label || labels.trigger || 'Start', kind: 'trigger', status: 'ran', fields: buildFieldTree(actual) });
  }
  return groups;
}

function treeMatches(node: FieldTreeNode, query: string): boolean {
  if (`${node.path} ${node.label} ${node.value || ''}`.toLowerCase().includes(query)) return true;
  return node.children.some((child) => treeMatches(child, query));
}

function filterTree(nodes: FieldTreeNode[], query: string): FieldTreeNode[] {
  return nodes.flatMap((node) => {
    if (treeMatches(node, query)) {
      if (`${node.label} ${node.value || ''} ${node.path}`.toLowerCase().includes(query)) return [node];
      return [{ ...node, children: filterTree(node.children, query) }];
    }
    return [];
  });
}

export function filterDataGroups(groups: DataGroup[], query: string): DataGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;
  return groups.flatMap((group) => {
    if (`${group.label} ${group.kind}`.toLowerCase().includes(q)) return [group];
    const fields = filterTree(group.fields, q);
    return fields.length ? [{ ...group, fields }] : [];
  });
}

export function flattenTree(nodes: FieldTreeNode[], depth = 0, out: { node: FieldTreeNode; depth: number }[] = []) {
  for (const node of nodes) {
    if (node.value !== undefined || !node.children.length) out.push({ node, depth });
    if (node.children.length) flattenTree(node.children, node.value !== undefined ? depth + 1 : depth, out);
  }
  return out;
}

function assign(target: Record<string, unknown>, segments: string[], value: unknown): void {
  if (!segments.length) return;
  const [head, ...rest] = segments;
  if (!rest.length) {
    target[head] = value;
    return;
  }
  if (/^\d+$/.test(rest[0])) {
    const list = Array.isArray(target[head]) ? target[head] as unknown[] : [];
    target[head] = list;
    const index = Number(rest[0]);
    if (rest.length === 1) list[index] = value;
    else {
      list[index] ??= {};
      assign(list[index] as Record<string, unknown>, rest.slice(1), value);
    }
  } else {
    const child = target[head] && typeof target[head] === 'object' && !Array.isArray(target[head]) ? target[head] as Record<string, unknown> : {};
    target[head] = child;
    assign(child, rest, value);
  }
}

export function fieldsObject(fields: PreviewField[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const path = field.path.replace(/^\$json\./, '').replace(/\[(\d+)\]/g, '.$1');
    if (field.value !== undefined) assign(out, path.split('.'), field.value);
  }
  return out;
}
