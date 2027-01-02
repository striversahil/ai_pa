// modules/ops/plan.ts — what a rule's actions amount to once defaults apply.
//
// PURE and sync-only. The senders (`outcomes.ts`, `tasks.ts`) and the workflow
// comparison (`workflows/ops.ts`) share these defaults, so "the same plan" means
// the same tasks and notifications per person, not the same JSON.
import type { EvalRow } from './conditions';
import type { NotifyItem } from './notify';
import type { Rule, RuleAction } from './rules';
import type { TaskActionParams } from './tasks';

export function taskCategory(rule: Rule, params: TaskActionParams): string {
  const explicit = String(params.category ?? '').trim();
  if (explicit) return explicit.slice(0, 60);
  // Stable per eventType so a second event of the same kind converges onto the
  // same open task instead of opening a twin.
  return `ops:${String(rule.eventType || 'event').slice(0, 56)}`;
}

export function taskTitle(rule: Rule, params: TaskActionParams, entry: EvalRow): string {
  const explicit = String(params.title ?? '').trim();
  if (explicit) return explicit.slice(0, 200);
  const who = [entry.entityType, entry.entityId].filter(Boolean).join(' ');
  return `${rule.name || rule.eventType}${who ? ` · ${who}` : ''}`.slice(0, 200);
}

/** Hours until due, or 0 for a task without a due date. */
export function taskHours(params: TaskActionParams): number {
  const hours = Number(params.dueInHours);
  return Number.isFinite(hours) && hours > 0 ? Math.min(hours, 24 * 365) : 0;
}

/** One notification per recipient; empty when the action names nobody. */
export function notifyItems(rule: Rule | undefined, action: RuleAction, entry: EvalRow): NotifyItem[] {
  const ids = (Array.isArray(action.params?.employeeIds) ? (action.params!.employeeIds as unknown[]) : [])
    .map((x) => String(x ?? '').trim())
    .filter(Boolean);
  const title = String(action.params?.title ?? rule?.name ?? entry.eventType ?? 'Operations event').slice(0, 200);
  const body = String(action.params?.body ?? `${entry.entityType ?? ''} ${entry.entityId ?? ''}`.trim()).slice(0, 1000);
  return ids.map((employeeId) => ({ employeeId, title, body, entityType: entry.entityType, entityId: entry.entityId }));
}

/** Comparable deliveries in send order (tasks first); null when the rule did not match. */
export function deliveries(rule: Rule | undefined, entry: EvalRow): string {
  if (!rule) return 'null';
  const tasks = rule.actions.filter((a) => a.kind === 'task').map((a) => {
    const params = (a.params ?? {}) as TaskActionParams;
    return [String(params.assigneeId ?? '').trim(), taskCategory(rule, params), taskTitle(rule, params, entry),
      taskHours(params), String(params.priority ?? '').toUpperCase()];
  });
  const notices = rule.actions.filter((a) => a.kind === 'notify')
    .flatMap((a) => notifyItems(rule, a, entry).map((i) => [i.employeeId, i.title, i.body]));
  return JSON.stringify({ tasks, notices });
}
