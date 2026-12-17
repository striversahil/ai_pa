import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import {
  deleteEmailCampaign,
  getEmailCampaign,
  listEmailRecipients,
} from "@/lib/email-campaigns";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const campaign = await getEmailCampaign(id);
  if (!campaign) return bad("Email campaign not found.", 404);
  const recipients = await listEmailRecipients(campaign.id, 200);
  return ok({ campaign, recipients });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    const removed = await deleteEmailCampaign(id);
    if (!removed) return bad("Email campaign not found.", 404);
    return ok({ ok: true });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not delete the email campaign.");
  }
}
