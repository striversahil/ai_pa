import { requireInput as check } from '../ap-flow/messaging/pure';
import { record } from '../ap-flow/messaging/audit';
import { getRuleForEdit } from '../ops/api';
import type { Rule } from '../ops/rules';
import type { Condition, Predicate } from '../ops/conditions';
import { command } from './service';
import { fieldList, validate, type Data, type Graph, type Source, type Step } from './engine';
import { businessEvents } from './events';
import { builtins, project } from './ops';

const prefixes: [string, Source][] = [
  ['quotation.', 'quotation'], ['quote.', 'quotation'], ['order.', 'order'], ['customer.', 'customer'],
  ['enquiry.', 'enquiry'], ['lead.', 'lead'], ['task.', 'work'], ['dispatch.', 'dispatch'],
  ['payment.', 'payments'], ['payments.', 'payments'], ['inbox.', 'inbox'], ['message.', 'inbox'],
];
function sourceFor(eventType: string): Source | undefined {
  return prefixes.find(([prefix]) => eventType.startsWith(prefix))?.[1];
}
function fieldFor(path: string): string {
  const parts = String(path || '').split('.');
  if (parts[0] === 'changes' || parts[0] === 'payload') return parts.slice(1).join('.');
  return parts.join('.');
}
function mapPredicate(p: Predicate, allowed: string[], rule: Rule): Data {
  check(p.op !== 'changed', `Rule condition “${p.path} changed” needs a field-change trigger and cannot be converted yet`);
  const field = fieldFor(p.path);
  check(field && !field.includes('.') && allowed.includes(field),
    `Rule condition ${p.path} is not a field on the ${rule.eventType} source yet`);
  const ops: Record<string, string> = { eq: 'equals', neq: 'not equal', gt: '>', gte: '>=', lt: '<', lte: '<=', contains: 'contains' };
  if (p.op === 'exists') return { field, op: 'present' };
  const value = p.value;
  if (p.op === 'in') {
    check(Array.isArray(value) && value.length > 0 && value.every(v => v == null || typeof v !== 'object'),
      `Rule condition ${p.path} in [...] needs simple values`);
    const rules = value.map(v => ({ field, op: 'equals', value: String(v ?? '') }));
    return rules.length === 1 ? rules[0] : { rules, join: 'any' };
  }
  check(ops[p.op], `Rule operator ${p.op} is not supported in visual conditions`);
  check(value === undefined || value === null || typeof value !== 'object', `Rule condition ${p.path} needs a simple value`);
  return { field, op: ops[p.op], value: String(value ?? '') };
}
function mapCondition(condition: Condition, allowed: string[], rule: Rule): Data | null {
  const all = (condition.all || []).map(p => mapPredicate(p, allowed, rule));
  const any = (condition.any || []).map(p => mapPredicate(p, allowed, rule));
  if (!all.length && !any.length) return null;
  if (!any.length) return { rules: all, join: 'all' };
  if (!all.length) return { rules: any, join: 'any' };
  return { rules: [...all, { rules: any, join: 'any' }], join: 'all' };
}
function recipientFields(params: Data): Data {
  const ids = Array.isArray(params.employeeIds) ? params.employeeIds.map(v => String(v ?? '').trim()).filter(Boolean) : [];
  check(ids.length > 0, 'Notify action has no recipients to convert');
  return { ids };
}
function actionNodes(rule: Rule): Step[] {
  const nodes: Step[] = [];
  let index = 0;
  for (const action of rule.actions) {
    if (action.kind === 'ignore') continue;
    const params = (action.params || {}) as Data;
    if (action.kind === 'notify') {
      const { ids } = recipientFields(params);
      for (const employee of ids) {
        const dynamic = /^{{([\w.-]+)}}$/.exec(employee);
        nodes.push({
          id: `a${++index}`, kind: 'notify', x: 520 + index * 230, y: 0,
          label: `Notify ${dynamic ? dynamic[1] : employee}`, ...(dynamic ? { recipient: 'field', employeePath: dynamic[1] } : { employee }),
          title: String(params.title || rule.name || rule.eventType || 'Operations event').slice(0, 200),
          // Mirrors the dispatcher's default text (ops/plan.ts).
          body: String(params.body || '{{entityType?}} {{entityId?}}').slice(0, 1000),
        });
      }
      continue;
    }
    check(action.kind === 'task', `Rule action ${action.kind} is not convertible`);
    const employee = String(params.assigneeId ?? '').trim();
    check(employee, 'Task action has no assignee to convert');
    const priority = String(params.priority ?? '').toUpperCase();
    const dynamic = /^{{([\w.-]+)}}$/.exec(employee);
    const hours = Number(params.dueInHours);
    nodes.push({
      id: `a${++index}`, kind: 'task', x: 520 + index * 230, y: 0,
      label: String(params.title || rule.name || 'Create task').slice(0, 120),
      ...(dynamic ? { recipient: 'field', employeePath: dynamic[1] } : { employee }),
      body: String(params.title || `${rule.name || rule.eventType} · {{entityType?}} {{entityId?}}`).slice(0, 200),
      hours: Number.isFinite(hours) && hours > 0 ? Math.min(hours, 8760) : 0,
      category: String(params.category || `ops:${rule.eventType}`).slice(0, 60),
      ...(priority ? { priority } : {}),
    });
  }
  return nodes;
}
export function visualGraphFor(rule: Rule): Graph {
  const source = sourceFor(rule.eventType);
  const business = !!source && !!businessEvents[source]?.includes(rule.eventType);
  const triggerSource: Source = business ? source! : 'event';
  const trigger: Step = { id: 'start', kind: 'trigger', x: 0, y: 0,
    source: triggerSource, mode: business ? 'business' : 'handover', eventType: rule.eventType,
    ...(!business ? { ruleId: rule.id } : {}) };
  const allowed = fieldList(triggerSource);
  const condition = mapCondition(rule.condition, allowed, rule);
  const actions = actionNodes(rule);
  const nodes: Step[] = [trigger];
  const edges: Graph['edges'] = [];
  function link(from: string, port: string, to: string) { edges.push({ from, port, to }); }
  if (condition) {
    nodes.push({ id: 'when', kind: 'condition', x: 260, y: 0, label: 'Rule condition', ...condition });
    link('start', 'next', 'when');
    if (actions.length) {
      link('when', 'yes', actions[0].id);
      nodes.push(...actions);
      for (let i = 0; i < actions.length; i++) {
        if (i + 1 < actions.length) link(actions[i].id, 'next', actions[i + 1].id);
        else link(actions[i].id, 'next', 'end');
      }
    } else link('when', 'yes', 'end');
    const endX = 520 + actions.length * 230;
    nodes.push({ id: 'end', kind: 'stop', x: endX, y: 0 },
      { id: 'no', kind: 'stop', x: endX, y: 140, label: 'Condition not met' });
    link('when', 'no', 'no');
  } else if (actions.length) {
    nodes.push(...actions);
    link('start', 'next', actions[0].id);
    for (let i = 0; i < actions.length; i++) {
      if (i + 1 < actions.length) link(actions[i].id, 'next', actions[i + 1].id);
      else link(actions[i].id, 'next', 'end');
    }
    nodes.push({ id: 'end', kind: 'stop', x: 520 + actions.length * 230, y: 0 });
  } else {
    nodes.push({ id: 'end', kind: 'stop', x: 260, y: 0 });
    link('start', 'next', 'end');
  }
  const snapshot = { ruleId: rule.id, version: rule.version, eventType: rule.eventType,
    priority: rule.priority, continueMatch: rule.continueMatch, condition: rule.condition, actions: rule.actions };
  nodes.push({ id: 'source_note', kind: 'note', x: 0, y: 160, label: 'Original Ops rule',
    body: `Converted from Ops rule ${rule.name || rule.id} (${rule.id}) v${rule.version}.\n\n${JSON.stringify(snapshot, null, 2)}` });
  return { name: `${rule.name || rule.eventType} · Ops visual`.slice(0, 120), account: '', category: 'ops', nodes, edges };
}

export async function convertRule(env: any, actor: string, input: Data, now: Date) {
  const db = env.DB, at = now.toISOString();
  const { id } = input;
  const rule = builtins.find(r => r.id === id) ?? await getRuleForEdit(db, id);
  check(rule && rule.version === input.version, 'Rule changed. Refresh the inventory.');
  const old = await db.prepare('SELECT * FROM hlp_workflow_ops WHERE ruleId=?').bind(id).first();
  if (old?.workflowId) {
    const existing = await db.prepare('SELECT id,revision FROM hlp_workflow WHERE id=?').bind(old.workflowId).first();
    if (existing) return { id: existing.id, workflowId: existing.id, revision: existing.revision, created: false };
  }
  const graph = visualGraphFor(rule as Rule);
  validate(graph);
  const saved = await command(env, actor, { action: 'save', graph }, now);
  const write = old
    ? db.prepare('UPDATE hlp_workflow_ops SET workflowId=?,updatedAt=? WHERE ruleId=?').bind(saved.id, at, id)
    : db.prepare(`INSERT INTO hlp_workflow_ops(ruleId,sourceVersion,graph,draft,mode,revision,published,since,updatedAt,workflowId)
        VALUES(?,?,?,?,'legacy',0,0,?,?,?)`).bind(id, rule.version, JSON.stringify(project(rule as Rule)),
        JSON.stringify(project(rule as Rule)), at, at, saved.id);
  check(await record(db, actor, id, 'event workflow convert', [write], { workflowId: saved.id }), 'Event workflow changed');
  return { id: saved.id, workflowId: saved.id, revision: saved.revision, created: true };
}
