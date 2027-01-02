// modules/ops/tasks.ts — a matched `task` action becomes a REAL task (P4-2).
//
// Two layers, one owner each:
//   • the core write (core_action + core_action_event) is done by
//     `modules/core/projectors.ts#projectRuleTask` — the only place allowed to
//     write core_* tables;
//   • provenance and the richer lifecycle live in the `hlp_task_metadata`
//     sidecar (helpers), written here.
//
// Recipients are EXPLICIT for now (`assigneeId`). ENTITY_OWNER / REPORTING_MANAGER
// / DEPARTMENT_ROLE strategies need the org graph and land with escalation
// (Phase 6); a rule that names no assignee is refused at save time, and an
// employee with no login is recorded as an assignment exception, never dropped.
import { prisma } from '../../shared/prisma-d1';
import { projectRuleTask } from '../core/projectors';
import { recordAssignmentException } from './exceptions';
import { notifyAndBroadcast } from './notify';
import { taskCategory, taskHours, taskTitle } from './plan';
import type { EvalRow } from './conditions';
import type { Rule } from './rules';

export interface TaskActionParams {
  assigneeId?: string;
  title?: string;
  category?: string;
  /** Due date as an offset from now; the engine never guesses a calendar date. */
  dueInHours?: number;
  priority?: string;
}

export interface TaskOutcome {
  created: number;
  reused: number;
  actionIds: string[];
  exceptions: number;
}

function dueFrom(params: TaskActionParams): string | null {
  const hours = taskHours(params);
  return hours ? new Date(Date.now() + hours * 3_600_000).toISOString() : null;
}

/** Provenance + lifecycle skeleton, straight into the helper sidecar. */
async function recordTaskMetadata(
  env: any,
  actionId: string,
  rule: Rule,
  entry: EvalRow,
  resolution: string,
): Promise<void> {
  const db = env?.DB;
  if (!db?.prepare) return;
  const at = new Date().toISOString();
  try {
    await db
      .prepare(
        `INSERT INTO hlp_task_metadata (actionId, sourceEventId, sourceRuleId, resolution, createdAt, updatedAt)
         VALUES (?,?,?,?,?,?)
         ON CONFLICT(actionId) DO UPDATE SET
           sourceEventId = excluded.sourceEventId, sourceRuleId = excluded.sourceRuleId,
           resolution = excluded.resolution, updatedAt = excluded.updatedAt`,
      )
      .bind(actionId, String(entry.id ?? ''), rule.id, String(resolution).slice(0, 60), at, at)
      .run();
  } catch {
    /* the sidecar is additive metadata: a miss must not undo the task */
  }
}

/**
 * Create (or converge onto) one task per `task` action. Never throws: the
 * caller owns the delivery claim.
 */
export async function createTasksForRule(
  env: any,
  entry: EvalRow,
  rule: Rule,
  actions: { kind: string; params?: Record<string, unknown> }[],
): Promise<TaskOutcome> {
  const out: TaskOutcome = { created: 0, reused: 0, actionIds: [], exceptions: 0 };
  for (const raw of actions) {
    if (raw.kind !== 'task') continue;
    const params = (raw.params ?? {}) as TaskActionParams;
    const assigneeId = String(params.assigneeId ?? '').trim();
    if (!assigneeId) {
      out.exceptions++;
      await recordAssignmentException(env, {
        logId: entry.id,
        entityType: entry.entityType,
        entityId: entry.entityId,
        reason: 'task rule resolved no assignee',
      });
      continue;
    }
    const category = taskCategory(rule, params);
    const title = taskTitle(rule, params, entry);
    try {
      const result = await projectRuleTask(prisma, {
        category,
        title,
        entityType: entry.entityType,
        entityId: entry.entityId,
        assigneeId,
        dueAt: dueFrom(params),
        priority: params.priority,
        sourceEventId: entry.id,
        sourceRuleId: rule.id,
      });
      if (result.created) {
        out.created++;
        await recordTaskMetadata(env, result.actionId, rule, entry, 'open');
        await notifyAndBroadcast(
          env,
          [{ employeeId: assigneeId, title: 'New task assigned', body: title, entityType: 'core_action', entityId: result.actionId, actionId: result.actionId }],
          rule.id,
        );
      } else {
        out.reused++;
      }
      out.actionIds.push(result.actionId);
    } catch {
      out.exceptions++;
      await recordAssignmentException(env, {
        logId: entry.id,
        entityType: entry.entityType,
        entityId: entry.entityId,
        reason: 'task creation failed',
      });
    }
  }
  return out;
}