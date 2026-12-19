import { ApiError } from "../api-http";
import { emitWebhookEvent } from "../webhook-events";
import { executeSchedule } from "./executors";
import {
  claimDueSchedules,
  finishScheduleRun,
  insertScheduleRun,
  reclaimStaleSchedules,
  updateScheduleFields,
} from "./store";
import { nextOccurrence } from "./time";
import { ScheduleError, type ScheduleRecord } from "./types";

function channelsForSchedule(schedule: ScheduleRecord): string[] {
  if (schedule.kind === "whatsapp.message" || schedule.kind === "whatsapp.campaign.action") {
    return ["WHATSAPP"];
  }
  if (schedule.kind === "email.campaign.action") return ["EMAIL"];
  if (schedule.kind === "ads.status" || schedule.kind === "ads.hierarchy.status") return ["META_ADS"];
  return [];
}

export function scheduleErrorInfo(error: unknown): { code: string; message: string } {
  if (error instanceof ScheduleError) return { code: error.code, message: error.message };
  if (error instanceof ApiError) return { code: error.code, message: error.message };
  const object = (error || {}) as {
    code?: unknown;
    message?: unknown;
    httpStatus?: unknown;
  };
  const message = error instanceof Error ? error.message : String(object.message || "Schedule execution failed");
  if (typeof object.code === "number") return { code: "META_" + object.code, message };
  if (typeof object.code === "string" && object.code) return { code: object.code, message };
  if (typeof object.httpStatus === "number") return { code: "EXECUTION_FAILED", message };
  return { code: "EXECUTION_FAILED", message };
}

/** Runs a schedule already claimed (status RUNNING) and records its run row. */
export async function executeClaimedSchedule(schedule: ScheduleRecord): Promise<boolean> {
  const runAt = schedule.next_run_at || new Date().toISOString();
  const runId = await insertScheduleRun(schedule.id, runAt);
  try {
    const result = await executeSchedule(schedule);
    await finishScheduleRun(runId, "SUCCESS", result);
    if (schedule.schedule_type === "recurring" && schedule.recurrence) {
      const next = nextOccurrence(schedule.recurrence, schedule.timezone, new Date());
      await updateScheduleFields(schedule.id, {
        status: "SCHEDULED",
        next_run_at: next.toISOString(),
        last_error: null,
        completed_at: null,
      });
    } else {
      await updateScheduleFields(schedule.id, {
        status: "COMPLETED",
        next_run_at: null,
        last_error: null,
        completed_at: new Date().toISOString(),
      });
    }
    await emitWebhookEvent(
      "schedule.executed",
      {
        schedule_id: schedule.id,
        run_id: runId,
        kind: schedule.kind,
        target_id: schedule.target_id,
        result,
      },
      { channels: channelsForSchedule(schedule) }
    );
    return true;
  } catch (error) {
    const info = scheduleErrorInfo(error);
    await finishScheduleRun(runId, "FAILED", {}, info.code + ": " + info.message);
    await updateScheduleFields(schedule.id, {
      status: "FAILED",
      next_run_at: null,
      last_error: info.message,
      completed_at: new Date().toISOString(),
    });
    await emitWebhookEvent(
      "schedule.failed",
      {
        schedule_id: schedule.id,
        run_id: runId,
        kind: schedule.kind,
        target_id: schedule.target_id,
        error_code: info.code,
        error_message: info.message,
      },
      { channels: channelsForSchedule(schedule) }
    );
    return false;
  }
}

export async function processDueSchedules(): Promise<{
  processed: number;
  executed: number;
  failed: number;
}> {
  await reclaimStaleSchedules();
  const due = await claimDueSchedules(new Date().toISOString(), 10);
  let executed = 0;
  let failed = 0;
  for (const schedule of due) {
    const ok = await executeClaimedSchedule(schedule);
    if (ok) executed += 1;
    else failed += 1;
  }
  return { processed: due.length, executed, failed };
}
