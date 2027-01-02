"use client";
import { useState } from 'react';
import { Braces, Calendar, ChevronDown, ChevronRight, Database, Hash, List, ToggleLeft, Type } from 'lucide-react';
import { filterDataGroups, fieldsObject, flattenTree, type DataGroup, type FieldTreeNode, type PreviewField } from '@/integrations/workflow-data';
import { inputClass } from './gateway-ui';
import { dragSource, useFieldDrag } from './WorkflowFieldDrag';

function TypeIcon({ type }: { type?: string }) {
  if (type === 'number' || type === 'integer' || type === 'decimal') return <Hash size={11} className="shrink-0 opacity-65" />;
  if (type === 'boolean') return <ToggleLeft size={11} className="shrink-0 opacity-65" />;
  if (type === 'array') return <List size={11} className="shrink-0 opacity-65" />;
  if (type === 'object') return <Braces size={11} className="shrink-0 opacity-65" />;
  if (type === 'date') return <Calendar size={11} className="shrink-0 opacity-65" />;
  return <Type size={11} className="shrink-0 opacity-65" />;
}

function countLeaves(nodes: FieldTreeNode[]): number {
  return nodes.reduce((total, node) => total + (node.value !== undefined ? 1 : 0) + countLeaves(node.children), 0);
}

const dragField = (node: FieldTreeNode) => ({ path: node.path, label: node.label, value: node.masked ? undefined : node.value });

function DraggableLeaf({ node, depth, status, readOnly }: { node: FieldTreeNode; depth: number; status: 'ran' | 'not_run'; readOnly: boolean }) {
  const lifted = useFieldDrag().field?.path === node.path;
  return <div title={node.path} {...(readOnly ? {} : dragSource(dragField(node)))}
    className={`group flex items-start justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-indigo-500/10 ${readOnly ? '' : 'cursor-grab select-none'} ${lifted ? 'opacity-40' : status === 'not_run' ? 'opacity-60' : ''}`}
    style={{ marginLeft: `${depth * 12}px` }}>
    <span className="flex min-w-0 items-start gap-1.5">
      <span className="mt-0.5"><TypeIcon type={node.type} /></span>
      <span className="min-w-0">
        <span className="block break-all text-[11px] font-medium">{node.value !== undefined ? node.label : node.label}</span>
      </span>
    </span>
    {node.value !== undefined && <span className="max-w-[48%] truncate text-right text-[11px] text-teal-600 dark:text-teal-300" title={node.value}>{node.masked ? '••••••••' : node.value}</span>}
  </div>;
}

function TreeBranch({ nodes, depth = 0, collapsed, toggle, status, readOnly }: {
  nodes: FieldTreeNode[]; depth?: number; collapsed: Set<string>; toggle: (path: string) => void; status: 'ran' | 'not_run'; readOnly: boolean;
}) {
  return <div className="space-y-0.5">{nodes.map((node) => <div key={node.path}>
    {node.children.length ? <>
      <button type="button" onClick={() => toggle(node.path)} className="flex w-full items-center gap-1 rounded-lg px-1.5 py-1 text-left hover:bg-indigo-500/10"
        style={{ paddingLeft: `${6 + depth * 12}px` }}>
        {collapsed.has(node.path) ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
        <span className="font-medium break-all">{node.label}</span>
        <span className="ml-auto text-[10px] opacity-50">{countLeaves(node.children)}</span>
      </button>
      {!collapsed.has(node.path) && <TreeBranch nodes={node.children} depth={depth + 1} collapsed={collapsed} toggle={toggle} status={status} readOnly={readOnly} />}
    </> : <DraggableLeaf node={node} depth={depth} status={status} readOnly={readOnly} />}
  </div>)}</div>;
}

export function WorkflowDataExplorer({ groups, rawFields, readOnly = false }: {
  groups: DataGroup[]; rawFields: PreviewField[]; readOnly?: boolean;
}) {
  const [view, setView] = useState<'schema' | 'table' | 'json'>('schema');
  const [query, search] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const filtered = filterDataGroups(groups, query);
  const toggle = (path: string) => {
    setCollapsed((old) => {
      const next = new Set(old);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  };
  const rows = filtered.flatMap((group) => flattenTree(group.fields).map(({ node, depth }) => ({ group, node, depth })));
  return <section className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-2.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="flex items-center gap-1.5"><Database size={14} /> Input data</strong>
      <div className="flex gap-0.5 rounded-lg bg-[var(--bg-input)] p-0.5 text-[10px]">
        {(['schema', 'table', 'json'] as const).map((option) => <button type="button" key={option} aria-pressed={view === option}
          className={`rounded px-2 py-0.5 capitalize ${view === option ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'opacity-65'}`}
          onClick={() => setView(option)}>{option}</button>)}
      </div>
    </div>
    <input aria-label="Search input fields" className={inputClass} placeholder="Search earlier nodes, fields or values" value={query} onChange={(event) => search(event.target.value)} />
    <p className="text-[10px] opacity-55">Drag a field onto any highlighted setting, or insert it from the field picker.</p>
    {view === 'json' ? <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2 text-[11px]">{JSON.stringify(fieldsObject(rawFields), null, 2)}</pre>
      : view === 'table' ? <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-[var(--border-card)]">
        <table className="w-full text-left text-[11px]"><thead className="sticky top-0 bg-[var(--bg-card)]"><tr><th className="p-1.5">Node</th><th className="p-1.5">Field</th><th className="p-1.5">Value</th></tr></thead>
          <tbody>{rows.map(({ group, node }) => <tr key={`${group.id}:${node.path}`} title={node.path} {...(readOnly ? {} : dragSource(dragField(node)))}
            className={`border-t border-[var(--border-card)] hover:bg-indigo-500/10 ${readOnly ? '' : 'cursor-grab select-none'}`}>
            <td className="p-1.5 align-top opacity-70">{group.label}</td><td className="p-1.5 align-top break-all">{node.label}</td>
            <td className="p-1.5 align-top break-all text-teal-600 dark:text-teal-300">{node.value ?? <span className="opacity-45">Not run yet</span>}</td>
          </tr>)}
          {!rows.length && <tr><td colSpan={3} className="p-3 opacity-60">No matching fields</td></tr>}
          </tbody></table></div>
        : <div className="min-h-0 flex-1 space-y-2 overflow-auto pr-1">
          {filtered.map((group) => <div key={group.id} className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/50">
            <div className="flex items-center gap-2 border-b border-[var(--border-card)] px-2 py-1.5">
              <span className={`h-1.5 w-1.5 rounded-full ${group.status === 'ran' ? 'bg-teal-500' : 'bg-slate-400'}`} />
              <strong className="truncate text-[11px]">{group.label}</strong>
              <span className="ml-auto text-[10px] opacity-50">{group.status === 'ran' ? `${countLeaves(group.fields)} field${countLeaves(group.fields) === 1 ? '' : 's'}` : 'Not run yet'}</span>
            </div>
            <div className="p-1"><TreeBranch nodes={group.fields} collapsed={collapsed} toggle={toggle} status={group.status} readOnly={readOnly} /></div>
          </div>)}
          {!filtered.length && <p className="rounded-xl border border-dashed border-[var(--border-card)] p-3 text-center opacity-60">No matching input fields</p>}
        </div>}
  </section>;
}
