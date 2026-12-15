import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { cancelCampaign, pauseCampaign, resumeCampaign, startCampaign } from "@/lib/campaigns";
import { bad, ok } from "@/lib/http";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    const body = (await request.json()) as { action?: string };
    const action = String(body.action || "");
    if (action === "start") return ok({ campaign: await startCampaign(id) });
    if (action === "pause") return ok({ campaign: await pauseCampaign(id) });
    if (action === "resume") return ok({ campaign: await resumeCampaign(id) });
    if (action === "cancel") return ok({ campaign: await cancelCampaign(id) });
    return bad("Unknown campaign action.");
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not update campaign.");
  }
}
