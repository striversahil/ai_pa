import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { listWebhookDeliveries } from "@/lib/webhook-events";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") || 100);
  return ok({
    deliveries: await listWebhookDeliveries({
      subscriptionId: url.searchParams.get("subscriptionId"),
      status: url.searchParams.get("status"),
      limit: Number.isFinite(limit) ? limit : 100,
    }),
  });
}
