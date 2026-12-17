import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { getEmailSentToday } from "@/lib/email-campaigns";
import { checkEmailDns } from "@/lib/email-dns";
import { getEmailConfig } from "@/lib/email-settings";
import { computeWarmup } from "@/lib/email-utils";
import type { EmailDeliverabilityReport } from "@/lib/email-types";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const config = await getEmailConfig();
  const origin = requestOrigin(request);
  const [sentToday, checks] = await Promise.all([
    getEmailSentToday(),
    config.domain ? checkEmailDns(config.domain, config.dkimSelector) : Promise.resolve([]),
  ]);
  const report: EmailDeliverabilityReport = {
    checkedAt: new Date().toISOString(),
    domain: config.domain,
    dkimSelector: config.dkimSelector,
    checks,
    warmup: computeWarmup(config, sentToday),
    webhookUrl:
      origin +
      "/api/email/webhook?secret=" +
      encodeURIComponent(config.webhookSecret || ""),
    activeSubscription: config.domain && config.fromEmail ? "configured" : "missing",
  };
  return ok({ deliverability: report });
}
