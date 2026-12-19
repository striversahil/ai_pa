import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { cancelSchedule, getScheduleDetail, updateSchedule } from "@/lib/scheduler/service";
import { ScheduleError } from "@/lib/scheduler/types";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    return ok(await getScheduleDetail(id));
  } catch (error) {
    if (error instanceof ScheduleError) return bad(error.message, error.status, { code: error.code });
    return bad(error instanceof Error ? error.message : "Schedule not found.", 404);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return bad("Send the schedule changes as JSON.");
  }
  try {
    return ok({ schedule: await updateSchedule(id, body) });
  } catch (error) {
    if (error instanceof ScheduleError) return bad(error.message, error.status, { code: error.code });
    return bad(error instanceof Error ? error.message : "Could not update the schedule.");
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    return ok({ schedule: await cancelSchedule(id) });
  } catch (error) {
    if (error instanceof ScheduleError) return bad(error.message, error.status, { code: error.code });
    return bad(error instanceof Error ? error.message : "Could not cancel the schedule.");
  }
}
