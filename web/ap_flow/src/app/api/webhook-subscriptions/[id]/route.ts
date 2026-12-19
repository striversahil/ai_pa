import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import {
  deleteWebhookSubscription,
  getWebhookSubscription,
  updateWebhookSubscription,
} from "@/lib/webhook-events";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const subscription = await getWebhookSubscription(id);
  if (!subscription) return bad("Subscription not found.", 404);
  return ok({ subscription });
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
    return bad("Send the subscription changes as JSON.");
  }
  try {
    const subscription = await updateWebhookSubscription(id, body);
    if (!subscription) return bad("Subscription not found.", 404);
    return ok({ subscription });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not update webhook subscription.");
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const removed = await deleteWebhookSubscription(id);
  if (!removed) return bad("Subscription not found.", 404);
  return ok({ removed: true });
}
