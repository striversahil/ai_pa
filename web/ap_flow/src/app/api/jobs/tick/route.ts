import { NextResponse } from "next/server";
import { runDueCampaigns, type CampaignSliceResult } from "@/lib/runner";
import { withJobLock } from "@/lib/job-locks";
import { pollDueMarketplaces, type PullResult } from "@/lib/marketplace-pull";
import { envValue } from "@/lib/env";
import { runEmailSlice, type EmailSliceResult } from "@/lib/email-sender";
import { deliverDueWebhooks } from "@/lib/webhook-events";
import { processDueSchedules } from "@/lib/scheduler/dispatcher";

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
    let webhooks: { processed: number; delivered: number; failed: number } | null = null;
    let schedules: { processed: number; executed: number; failed: number } | null = null;
    const results = await withJobLock("cron:tick", 90, async () => {
      schedules = await processDueSchedules();
      campaigns = await runDueCampaigns();
      marketplaces = await pollDueMarketplaces();
      email = await runEmailSlice();
      webhooks = await deliverDueWebhooks();
      return campaigns;
    });
    if (!results) {
      return NextResponse.json({ ok: true, skipped: "held by another invocation" });
    }
    return NextResponse.json({ ok: true, schedules, results, marketplaces, email, webhooks });
  } catch (error) {
    console.error("[cron] tick failed", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Cron tick failed" },
      { status: 500 }
    );
  }
}
