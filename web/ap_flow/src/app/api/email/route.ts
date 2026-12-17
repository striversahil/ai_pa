import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { listEmailAudience, listEmailSuppressions } from "@/lib/email-audience";
import {
  getEmailSendStats,
  getEmailSentToday,
  listEmailCampaigns,
  listEmailEvents,
} from "@/lib/email-campaigns";
import { getPublicEmailSettings } from "@/lib/email-settings";
import { computeWarmup } from "@/lib/email-utils";
import type { EmailOverview } from "@/lib/email-types";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const [settings, stats, audience, sentToday, campaigns, suppressions, events] = await Promise.all([
    getPublicEmailSettings(),
    getEmailSendStats(),
    listEmailAudience(),
    getEmailSentToday(),
    listEmailCampaigns(100),
    listEmailSuppressions(),
    listEmailEvents(60),
  ]);
  const overview: EmailOverview = {
    settings,
    stats,
    audience: audience.stats,
    warmup: computeWarmup(settings, sentToday),
    campaigns,
    suppressions,
    events,
  };
  return ok({ overview });
}
