import { NextResponse } from "next/server";
import { runDueCampaigns, type CampaignSliceResult } from "@/lib/runner";
import { withJobLock } from "@/lib/job-locks";
import { pollDueMarketplaces, type PullResult } from "@/lib/marketplace-pull";
import { envValue } from "@/lib/env";
import { runEmailSlice, type EmailSliceResult } from "@/lib/email-sender";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const expected = envValue("CRON_SECRET") || "";
  const provided = request.headers.get("x-cron-secret") || "";
  if (!expected || provided !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    // One cron trigger fires every job. The lease stops an overlapping
    // invocation from draining the same queue twice.
    let campaigns: CampaignSliceResult[] = [];
    let marketplaces: PullResult[] = [];
    let email: EmailSliceResult | null = null;
    const results = await withJobLock("cron:tick", 90, async () => {
      campaigns = await runDueCampaigns();
      marketplaces = await pollDueMarketplaces();
      email = await runEmailSlice();
      return campaigns;
    });
    if (!results) {
      return NextResponse.json({ ok: true, skipped: "held by another invocation" });
    }
    return NextResponse.json({ ok: true, results, marketplaces, email });
  } catch (error) {
    console.error("[cron] tick failed", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Cron tick failed" },
      { status: 500 }
    );
  }
}
