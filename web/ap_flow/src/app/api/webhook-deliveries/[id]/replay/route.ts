import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { replayWebhookDelivery } from "@/lib/webhook-events";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const delivery = await replayWebhookDelivery(id);
  if (!delivery) return bad("Delivery not found.", 404);
  return ok({ delivery });
}
