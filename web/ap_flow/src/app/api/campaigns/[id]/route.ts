import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { campaignStats, listRecipients } from "@/lib/campaigns";
import { q } from "@/lib/db";
import { bad, ok } from "@/lib/http";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const status = url.searchParams.get("status") || "ALL";
  const campaignResult = await q(
    "SELECT c.*, t.name AS template_name, t.category, t.header_type, t.body_text, t.language FROM campaigns c JOIN templates t ON t.id = c.template_id WHERE c.id = $1",
    [id]
  );
  const campaign = campaignResult.rows[0];
  if (!campaign) return bad("Campaign not found.", 404);
  const [stats, recipients] = await Promise.all([
    campaignStats(id),
    listRecipients(id, page, status, 25),
  ]);
  return ok({ campaign, stats, recipients: recipients.rows, total: recipients.total, page });
}
