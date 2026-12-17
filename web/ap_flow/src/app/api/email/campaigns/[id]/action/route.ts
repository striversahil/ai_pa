import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { applyEmailCampaignAction, type EmailCampaignAction } from "@/lib/email-campaigns";
import { triggerEmailProcessing } from "@/lib/email-sender";

export const dynamic = "force-dynamic";

const ACTIONS: EmailCampaignAction[] = ["start", "pause", "resume", "cancel"];

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  let body: { action?: string };
  try {
    body = (await request.json()) as { action?: string };
  } catch {
    return bad("Send an action as JSON.");
  }
  const action = String(body?.action || "").trim().toLowerCase() as EmailCampaignAction;
  if (!ACTIONS.includes(action)) return bad("Action must be start, pause, resume or cancel.");
  try {
    const campaign = await applyEmailCampaignAction(id, action);
    if (action === "start" || action === "resume") triggerEmailProcessing();
    return ok({ campaign });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not update the email campaign.");
  }
}
