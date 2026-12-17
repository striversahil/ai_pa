import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { createTrackingLink, listTrackingLinks, type TrackingLinkInput } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const links = await listTrackingLinks(requestOrigin(request));
  return ok({ links });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: TrackingLinkInput;
  try {
    body = (await request.json()) as TrackingLinkInput;
  } catch {
    return bad("Send tracking link details as JSON.");
  }
  if (!body || typeof body !== "object") return bad("Send tracking link details as JSON.");
  try {
    const link = await createTrackingLink(body, requestOrigin(request));
    return ok({ link }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not create the tracking link.", 400);
  }
}
