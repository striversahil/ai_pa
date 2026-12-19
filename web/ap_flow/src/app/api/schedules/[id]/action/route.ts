import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { cancelSchedule, duplicateSchedule, pauseSchedule, resumeSchedule, runScheduleNow } from "@/lib/scheduler/service";
import { ScheduleError } from "@/lib/scheduler/types";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  let body: { action?: string; runAt?: string; name?: string };
  try {
    body = (await request.json()) as { action?: string; runAt?: string; name?: string };
  } catch {
    return bad("Send an action as JSON.");
  }
  const action = String(body.action || "").toLowerCase();
  try {
    if (action === "cancel") return ok({ schedule: await cancelSchedule(id) });
    if (action === "pause") return ok({ schedule: await pauseSchedule(id) });
    if (action === "resume") return ok({ schedule: await resumeSchedule(id) });
    if (action === "duplicate") return ok({ schedule: await duplicateSchedule(id, body) }, 201);
    if (action === "run-now") {
      const schedule = await runScheduleNow(id);
      return ok({ schedule });
    }
    return bad("Action must be cancel, pause, resume, duplicate or run-now.");
  } catch (error) {
    if (error instanceof ScheduleError) return bad(error.message, error.status, { code: error.code });
    return bad(error instanceof Error ? error.message : "Could not update the schedule.");
  }
}
