import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { createEmailCampaign, listEmailCampaigns, type CreateEmailCampaignInput } from "@/lib/email-campaigns";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  return ok({ campaigns: await listEmailCampaigns(100) });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: CreateEmailCampaignInput;
  try {
    body = (await request.json()) as CreateEmailCampaignInput;
  } catch {
    return bad("Send the email campaign as JSON.");
  }
  if (!body || typeof body !== "object") return bad("Send the email campaign as JSON.");
  try {
    const campaign = await createEmailCampaign(body);
    return ok({ campaign }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not create the email campaign.");
  }
}
