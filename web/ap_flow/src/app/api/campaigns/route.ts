import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createCampaign, listCampaigns } from "@/lib/campaigns";
import { q } from "@/lib/db";
import { bad, ok } from "@/lib/http";
import type { CampaignRecord } from "@/lib/types";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const campaigns = await listCampaigns();
  const templates = await q<{ id: string; name: string; category: string }>("SELECT id, name, category FROM templates");
  const map = new Map(templates.rows.map((row) => [row.id, row]));
  return ok({
    campaigns: campaigns.map((campaign) => ({
      ...campaign,
      template_name: map.get(campaign.template_id)?.name || "Template",
      category: map.get(campaign.template_id)?.category || "MARKETING",
    })),
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const body = (await request.json()) as {
      name?: string;
      templateId?: string;
      importId?: string;
      rate?: number;
      start?: boolean;
    };
    if (!body.templateId || !body.importId) return bad("Choose a template and a validated import.");
    const campaign = await createCampaign({
      name: String(body.name || ""),
      templateId: body.templateId,
      importId: body.importId,
      rate: Number(body.rate || 10),
    });
    let started: CampaignRecord = campaign;
    if (body.start) {
      const { startCampaign } = await import("@/lib/campaigns");
      started = await startCampaign(campaign.id);
    }
    return ok({ campaign: started }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not create campaign.");
  }
}
