import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { deleteTrackingLink, updateTrackingLink, type TrackingLinkInput } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  let body: TrackingLinkInput;
  try {
    body = (await request.json()) as TrackingLinkInput;
  } catch {
    return bad("Send tracking link changes as JSON.");
  }
  if (!body || typeof body !== "object") return bad("Send tracking link changes as JSON.");
  try {
    const link = await updateTrackingLink(id, body, requestOrigin(request));
    if (!link) return bad("Tracking link not found.", 404);
    return ok({ link });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not update the tracking link.", 400);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const removed = await deleteTrackingLink(id);
  if (!removed) return bad("Tracking link not found.", 404);
  return ok({ removed: true });
}
