import { NextResponse } from "next/server";
import { ApiError, apiOk, intQuery } from "../api-http";
import { getSchedule, getScheduleRuns } from "../scheduler/store";
import {
  cancelSchedule,
  createSchedule,
  duplicateSchedule,
  getScheduleDetail,
  listSchedulesWithCount,
  pauseSchedule,
  previewSchedule,
  resumeSchedule,
  runScheduleNow,
  scheduleKindsCatalog,
  updateSchedule,
} from "../scheduler/service";
import type { ApiRouteDef } from "./types";

async function listSchedulesHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const upcomingRaw = (ctx.query.get("upcoming") || "").toLowerCase();
  const filters = {
    status: ctx.query.get("status"),
    kind: ctx.query.get("kind"),
    targetId: ctx.query.get("targetId"),
    upcoming: upcomingRaw === "true" || upcomingRaw === "1",
    limit: intQuery(ctx.query.get("limit"), 100, 1, 200),
    offset: intQuery(ctx.query.get("offset"), 0, 0, 100000),
  };
  const result = await listSchedulesWithCount(filters);
  return apiOk({ schedules: result.schedules }, 200, {
    total: result.total,
    limit: filters.limit,
    offset: filters.offset,
  });
}

async function createScheduleHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const nested =
    body.schedule && typeof body.schedule === "object" && !Array.isArray(body.schedule)
      ? (body.schedule as Record<string, unknown>)
      : {};
  const schedule = await createSchedule({
    name: typeof (body.name ?? nested.name) === "string" ? String(body.name ?? nested.name) : undefined,
    kind: String(body.kind || ""),
    targetId: body.targetId ? String(body.targetId) : null,
    payload:
      body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : {},
    runAt:
      body.runAt !== undefined
        ? String(body.runAt)
        : body.scheduledAt !== undefined
          ? String(body.scheduledAt)
          : nested.runAt !== undefined
            ? String(nested.runAt)
            : nested.at !== undefined
              ? String(nested.at)
              : undefined,
    timezone:
      typeof (body.timezone ?? nested.timezone) === "string"
        ? String(body.timezone ?? nested.timezone)
        : undefined,
    scheduleType:
      typeof (body.scheduleType ?? nested.scheduleType) === "string"
        ? String(body.scheduleType ?? nested.scheduleType)
        : undefined,
    recurrence: body.recurrence !== undefined ? body.recurrence : nested.recurrence,
    createdBy: ctx.key?.id || null,
  });
  let nextRuns: string[] = schedule.next_run_at ? [schedule.next_run_at] : [];
  if (schedule.schedule_type === "recurring" && schedule.recurrence) {
    nextRuns = previewSchedule({
      runAt: schedule.next_run_at,
      timezone: schedule.timezone,
      recurrence: schedule.recurrence,
      count: 5,
    }).next_runs;
  }
  return apiOk({ schedule, next_runs: nextRuns }, 201);
}

async function kindsHandler(): Promise<NextResponse> {
  return apiOk({ kinds: scheduleKindsCatalog() });
}

async function previewHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk(previewSchedule(ctx.body));
}

async function detailHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk(await getScheduleDetail(ctx.params.id));
}

async function patchHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ schedule: await updateSchedule(ctx.params.id, ctx.body) });
}

async function deleteHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ schedule: await cancelSchedule(ctx.params.id) });
}

async function cancelHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ schedule: await cancelSchedule(ctx.params.id) });
}

async function pauseHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ schedule: await pauseSchedule(ctx.params.id) });
}

async function resumeHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ schedule: await resumeSchedule(ctx.params.id) });
}

async function duplicateHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ schedule: await duplicateSchedule(ctx.params.id, ctx.body) }, 201);
}

async function runNowHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const schedule = await runScheduleNow(ctx.params.id);
  const detail = await getScheduleDetail(ctx.params.id);
  return apiOk({ schedule, runs: detail.runs });
}

async function runsHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const schedule = await getSchedule(ctx.params.id);
  if (!schedule) throw new ApiError("Schedule not found.", 404, "NOT_FOUND");
  const limit = intQuery(ctx.query.get("limit"), 50, 1, 200);
  return apiOk({ runs: await getScheduleRuns(ctx.params.id, limit) });
}

export const scheduleRoutes: ApiRouteDef[] = [
  { method: "GET", path: "schedules", tag: "Schedules", summary: "List schedules (status, kind, targetId, upcoming, limit, offset)", scope: "read", handler: listSchedulesHandler },
  { method: "POST", path: "schedules", tag: "Schedules", summary: "Create a one-time or recurring marketing schedule", scope: "schedules:manage", handler: createScheduleHandler },
  { method: "GET", path: "schedules/kinds", tag: "Schedules", summary: "List schedule kinds with payload fields and recurrence support", scope: "read", handler: kindsHandler },
  { method: "POST", path: "schedules/preview", tag: "Schedules", summary: "Preview next run times for a timezone and recurrence rule", scope: "read", handler: previewHandler },
  { method: "GET", path: "schedules/:id", tag: "Schedules", summary: "Get schedule detail, linked target, preview and recent runs", scope: "read", handler: detailHandler },
  { method: "PATCH", path: "schedules/:id", tag: "Schedules", summary: "Edit or reschedule a SCHEDULED/PAUSED schedule", scope: "schedules:manage", handler: patchHandler },
  { method: "DELETE", path: "schedules/:id", tag: "Schedules", summary: "Cancel a schedule", scope: "schedules:manage", handler: deleteHandler },
  { method: "POST", path: "schedules/:id/cancel", tag: "Schedules", summary: "Cancel a schedule", scope: "schedules:manage", handler: cancelHandler },
  { method: "POST", path: "schedules/:id/pause", tag: "Schedules", summary: "Pause a recurring schedule", scope: "schedules:manage", handler: pauseHandler },
  { method: "POST", path: "schedules/:id/resume", tag: "Schedules", summary: "Resume a paused recurring schedule", scope: "schedules:manage", handler: resumeHandler },
  { method: "POST", path: "schedules/:id/duplicate", tag: "Schedules", summary: "Duplicate a schedule", scope: "schedules:manage", handler: duplicateHandler },
  { method: "POST", path: "schedules/:id/run-now", tag: "Schedules", summary: "Execute one occurrence immediately", scope: "schedules:manage", handler: runNowHandler },
  { method: "GET", path: "schedules/:id/runs", tag: "Schedules", summary: "List schedule run history", scope: "read", handler: runsHandler },
];
