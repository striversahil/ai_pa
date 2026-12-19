import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { createSchedule, listSchedulesWithCount } from "@/lib/scheduler/service";
import { ScheduleError } from "@/lib/scheduler/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") || 100);
  const offset = Number(url.searchParams.get("offset") || 0);
  const upcoming = ["true", "1"].includes((url.searchParams.get("upcoming") || "").toLowerCase());
  const result = await listSchedulesWithCount({
    status: url.searchParams.get("status"),
    kind: url.searchParams.get("kind"),
    targetId: url.searchParams.get("targetId"),
    upcoming,
    limit: Number.isFinite(limit) ? limit : 100,
    offset: Number.isFinite(offset) ? offset : 0,
  });
  return ok(result);
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return bad("Send the schedule as JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Send the schedule as JSON.");
  try {
    const schedule = await createSchedule({
      name: typeof body.name === "string" ? body.name : undefined,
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
            : undefined,
      timezone: typeof body.timezone === "string" ? body.timezone : undefined,
      scheduleType: typeof body.scheduleType === "string" ? body.scheduleType : undefined,
      recurrence: body.recurrence,
      createdBy: user.id,
    });
    return ok({ schedule }, 201);
  } catch (error) {
    if (error instanceof ScheduleError) return bad(error.message, error.status, { code: error.code });
    return bad(error instanceof Error ? error.message : "Could not create the schedule.");
  }
}
