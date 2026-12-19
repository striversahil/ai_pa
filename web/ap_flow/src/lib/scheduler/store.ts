import { randomUUID } from "node:crypto";
import { execute, one, q } from "../db";
import type { RecurrenceRule, ScheduleKind, ScheduleRecord, ScheduleRunRecord, ScheduleStatus } from "./types";

function toSchedule(row: Record<string, unknown>): ScheduleRecord {
  const recurrence = row.recurrence && typeof row.recurrence === "object"
    ? (row.recurrence as RecurrenceRule)
    : null;
  return {
    id: String(row.id),
    name: String(row.name),
    kind: String(row.kind) as ScheduleKind,
    target_id: (row.target_id as string | null) || null,
    payload: (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>,
    schedule_type: row.schedule_type === "recurring" ? "recurring" : "once",
    next_run_at: (row.next_run_at as string | null) || null,
    timezone: String(row.timezone || "UTC"),
    recurrence,
    status: String(row.status) as ScheduleStatus,
    attempts: Number(row.attempts || 0),
    last_error: (row.last_error as string | null) || null,
    last_run_at: (row.last_run_at as string | null) || null,
    completed_at: (row.completed_at as string | null) || null,
    created_by: (row.created_by as string | null) || null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function toRun(row: Record<string, unknown>): ScheduleRunRecord {
  return {
    id: String(row.id),
    schedule_id: String(row.schedule_id),
    run_at: String(row.run_at),
    started_at: (row.started_at as string | null) || null,
    finished_at: (row.finished_at as string | null) || null,
    status: String(row.status) as ScheduleRunRecord["status"],
    result: (row.result && typeof row.result === "object" ? row.result : {}) as Record<string, unknown>,
    error: (row.error as string | null) || null,
    created_at: String(row.created_at),
  };
}

export interface ScheduleFilters {
  status?: string | null;
  kind?: string | null;
  targetId?: string | null;
  upcoming?: boolean;
  limit?: number;
  offset?: number;
}

function filterClauses(filters: ScheduleFilters): { clauses: string[]; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (filters.status) {
    params.push(filters.status.toUpperCase());
    clauses.push("status = $" + params.length);
  }
  if (filters.kind) {
    params.push(filters.kind);
    clauses.push("kind = $" + params.length);
  }
  if (filters.targetId) {
    params.push(filters.targetId);
    clauses.push("target_id = $" + params.length);
  }
  if (filters.upcoming) {
    clauses.push("status = 'SCHEDULED' AND next_run_at IS NOT NULL");
  }
  return { clauses, params };
}

export async function listSchedules(filters: ScheduleFilters = {}): Promise<ScheduleRecord[]> {
  const { clauses, params } = filterClauses(filters);
  const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
  const limit = Math.max(1, Math.min(200, filters.limit || 100));
  params.push(limit);
  const limitIndex = params.length;
  params.push(Math.max(0, Math.round(filters.offset || 0)));
  const rows = await q(
    "SELECT * FROM schedules" + where + " ORDER BY COALESCE(next_run_at, created_at) DESC, created_at DESC LIMIT $" + limitIndex + " OFFSET $" + params.length,
    params
  );
  return rows.rows.map(toSchedule);
}

export async function countSchedules(filters: ScheduleFilters = {}): Promise<number> {
  const { clauses, params } = filterClauses(filters);
  const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
  const row = await one<{ count: number }>("SELECT COUNT(*) AS count FROM schedules" + where, params);
  return Number(row?.count || 0);
}

export async function getSchedule(id: string): Promise<ScheduleRecord | null> {
  const row = await one("SELECT * FROM schedules WHERE id = $1", [id]);
  return row ? toSchedule(row) : null;
}

export async function getScheduleRuns(scheduleId: string, limit = 50): Promise<ScheduleRunRecord[]> {
  const rows = await q(
    "SELECT * FROM schedule_runs WHERE schedule_id = $1 ORDER BY created_at DESC LIMIT $2",
    [scheduleId, Math.max(1, Math.min(200, limit))]
  );
  return rows.rows.map(toRun);
}

export async function insertSchedule(input: {
  name: string;
  kind: string;
  targetId?: string | null;
  payload: Record<string, unknown>;
  scheduleType: "once" | "recurring";
  nextRunAt: string;
  timezone: string;
  recurrence?: RecurrenceRule | null;
  createdBy?: string | null;
}): Promise<ScheduleRecord> {
  const id = randomUUID();
  await execute(
    `INSERT INTO schedules
       (id, name, kind, target_id, payload, schedule_type, next_run_at, timezone, recurrence, status, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'SCHEDULED',$10)`,
    [
      id,
      input.name,
      input.kind,
      input.targetId || null,
      JSON.stringify(input.payload),
      input.scheduleType,
      input.nextRunAt,
      input.timezone,
      input.recurrence ? JSON.stringify(input.recurrence) : null,
      input.createdBy || null,
    ]
  );
  return (await getSchedule(id)) as ScheduleRecord;
}

export async function updateScheduleFields(
  id: string,
  patch: {
    name?: string;
    payload?: Record<string, unknown>;
    schedule_type?: "once" | "recurring";
    next_run_at?: string | null;
    timezone?: string;
    recurrence?: RecurrenceRule | null;
    status?: ScheduleStatus;
    last_error?: string | null;
    completed_at?: string | null;
    attempts?: number;
  }
): Promise<ScheduleRecord | null> {
  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (column: string, value: unknown) => {
    params.push(value);
    sets.push(column + " = $" + params.length);
  };
  if (patch.name !== undefined) push("name", patch.name);
  if (patch.payload !== undefined) push("payload", JSON.stringify(patch.payload));
  if (patch.schedule_type !== undefined) push("schedule_type", patch.schedule_type);
  if (patch.next_run_at !== undefined) push("next_run_at", patch.next_run_at);
  if (patch.timezone !== undefined) push("timezone", patch.timezone);
  if (patch.recurrence !== undefined) {
    push("recurrence", patch.recurrence ? JSON.stringify(patch.recurrence) : null);
  }
  if (patch.status !== undefined) push("status", patch.status);
  if (patch.last_error !== undefined) push("last_error", patch.last_error);
  if (patch.completed_at !== undefined) push("completed_at", patch.completed_at);
  if (patch.attempts !== undefined) push("attempts", patch.attempts);
  if (sets.length === 0) return getSchedule(id);
  params.push(id);
  await execute(
    `UPDATE schedules SET ${sets.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = $${params.length}`,
    params
  );
  return getSchedule(id);
}

export async function insertScheduleRun(scheduleId: string, runAt: string): Promise<string> {
  const id = randomUUID();
  await execute(
    `INSERT INTO schedule_runs (id, schedule_id, run_at, started_at, status)
     VALUES ($1,$2,$3,CURRENT_TIMESTAMP,'RUNNING')`,
    [id, scheduleId, runAt]
  );
  return id;
}

export async function finishScheduleRun(
  runId: string,
  status: "SUCCESS" | "FAILED",
  result?: Record<string, unknown>,
  error?: string | null
): Promise<void> {
  await execute(
    `UPDATE schedule_runs
        SET status = $2, result = $3, error = $4, finished_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [runId, status, JSON.stringify(result || {}), error || null]
  );
}

export async function claimDueSchedules(nowIso: string, limit = 10): Promise<ScheduleRecord[]> {
  const rows = await q(
    `UPDATE schedules
        SET status = 'RUNNING', attempts = attempts + 1, last_run_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
      WHERE id IN (
        SELECT id FROM schedules
         WHERE status = 'SCHEDULED' AND next_run_at IS NOT NULL AND next_run_at <= $1
         ORDER BY next_run_at ASC LIMIT $2
      )
      AND status = 'SCHEDULED'
      RETURNING *`,
    [nowIso, limit]
  );
  return rows.rows.map(toSchedule);
}

export async function claimScheduleById(id: string): Promise<ScheduleRecord | null> {
  const rows = await q(
    `UPDATE schedules
        SET status = 'RUNNING', attempts = attempts + 1, last_run_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND status IN ('SCHEDULED','FAILED')
      RETURNING *`,
    [id]
  );
  return rows.rows[0] ? toSchedule(rows.rows[0]) : null;
}

export async function reclaimStaleSchedules(): Promise<number> {
  const stale = `status = 'RUNNING' AND datetime(updated_at) < datetime('now','-5 minutes')`;
  await execute(
    `UPDATE schedule_runs
        SET status = 'FAILED', error = COALESCE(error, 'Schedule execution was interrupted'),
            finished_at = CURRENT_TIMESTAMP
      WHERE status = 'RUNNING'
        AND schedule_id IN (SELECT id FROM schedules WHERE ${stale})`
  );
  return execute(
    `UPDATE schedules
        SET status = 'FAILED', last_error = 'Schedule was interrupted before execution completed',
            next_run_at = NULL, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE ${stale}`
  );
}
