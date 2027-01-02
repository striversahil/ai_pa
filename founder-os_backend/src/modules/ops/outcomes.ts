// modules/ops/outcomes.ts — applying a matched rule's action set (the IO half).
//
// Split from `rules.ts` so the rule STORE stays pure persistence (bundleable and
// testable against real SQLite) while the side effects — tasks, notifications,
// assignment exceptions — live with the other IO. The dispatcher owns the
// claim/lease; this module only performs the outcome and reports what happened.
//
// The action set is closed and grows only when the engine can honour the action:
// Phase 3 shipped `ignore | notify`, Phase 4 adds `task` (through the core
// producer + the sidecar). SLA/escalation/channel land later and are refused at
// save time, so an outcome never promises work the system cannot do.
import type { NotifyItem } from './notify';
import { notifyOnce } from '../workflows/delivery';
import { createTasksForRule } from './tasks';
import { recordAssignmentException } from './exceptions';
import { matchTrace } from './matching';
import type { EvalRow } from './conditions';
import type { Rule } from './rules';

export interface OutcomeSummary {
  /** `ignore` | `notify` | `task` | `task+notify` | `unmatched`. */
  resolution: string;
  ruleId: string | null;
  notified: number;
  created: number;
  exceptions: number;
  trace: string;
}

/** Unconfirmed sends propagate to the dispatcher that owns the claim. */
export async function applyRuleActions(env: any, entry: EvalRow, matched: Rule[]): Promise<OutcomeSummary> {
  const ruleId = matched[0]?.id ?? null;
  if (!matched.length) {
    return { resolution: 'unmatched', ruleId: null, notified: 0, created: 0, exceptions: 0, trace: matchTrace([], entry) };
  }

  const actions = matched.flatMap((r) => r.actions);
  const taskActions = actions.filter((a) => a.kind === 'task');
  const notifyActions = actions.filter((a) => a.kind === 'notify');
  const parts: string[] = [];
  let created = 0;
  let notified = 0;
  let exceptions = 0;

  if (taskActions.length) {
    const tasks = await createTasksForRule(env, entry, matched[0], taskActions);
    created = tasks.created;
    exceptions += tasks.exceptions;
    parts.push('task');
  }

  if (notifyActions.length) {
    const items: NotifyItem[] = [];
    const missing: string[] = [];
    for (const a of notifyActions) {
      const ids = (Array.isArray(a.params?.employeeIds) ? (a.params!.employeeIds as unknown[]) : [])
        .map((x) => String(x ?? '').trim())
        .filter(Boolean);
      if (!ids.length) {
        missing.push('(no recipients)');
        continue;
      }
      const title = String(a.params?.title ?? matched[0]?.name ?? entry.eventType ?? 'Operations event').slice(0, 200);
      const body = String(a.params?.body ?? `${entry.entityType ?? ''} ${entry.entityId ?? ''}`.trim()).slice(0, 1000);
      for (const emp of ids) {
        items.push({ employeeId: emp, title, body, entityType: entry.entityType, entityId: entry.entityId });
      }
    }
    for(const [index,item] of items.entries()) {
      notified+=await notifyOnce(env,JSON.stringify(['ops',entry.id,index,item.employeeId]),item);
    }
    if (missing.length) {
      exceptions += missing.length;
      await recordAssignmentException(env, {
        logId: entry.id,
        entityType: entry.entityType,
        entityId: entry.entityId,
        reason: 'notify rule resolved no recipient',
      });
    }
    parts.push('notify');
  }

  const resolution = parts.length ? parts.join('+') : 'ignore';
  return { resolution, ruleId, notified, created, exceptions, trace: matchTrace(matched, entry) };
}
