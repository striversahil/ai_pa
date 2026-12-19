import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { createWebhookSubscription, listWebhookSubscriptions } from "@/lib/webhook-events";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  return ok({ subscriptions: await listWebhookSubscriptions() });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return bad("Send the subscription as JSON.");
  }
  try {
    const result = await createWebhookSubscription(body);
    return ok(result, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not create webhook subscription.");
  }
}
