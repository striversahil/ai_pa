import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { listSubscribedApps, subscribeAppToWaba } from "@/lib/meta";
import { getMetaSettings } from "@/lib/settings";
import { bad, ok } from "@/lib/http";
import type { MetaConfig } from "@/lib/types";

async function health(config: MetaConfig, endpoint: string) {
  const stats = await q<{ count: number; last_at: string | null }>(
    "SELECT COUNT(*) AS count, MAX(created_at) AS last_at FROM webhook_events"
  );
  const row = stats.rows[0];
  let subscribed = false;
  let apps: Array<{ id: string; name: string }> = [];
  let checkError: string | null = null;

  if (!config.wabaId) {
    checkError = "Add your WhatsApp Business Account ID to check the subscription.";
  } else {
    try {
      apps = await listSubscribedApps(config);
      subscribed = apps.length > 0;
    } catch (error) {
      checkError = error instanceof Error ? error.message : "Could not check the Meta subscription.";
    }
  }

  return {
    endpoint,
    subscribed,
    apps,
    checkError,
    eventCount: Number(row?.count || 0),
    lastEventAt: row?.last_at || null,
  };
}

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const config = await getMetaSettings();
  const endpoint = new URL(request.url).origin + "/api/webhook";
  return ok(await health(config, endpoint));
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const config = await getMetaSettings();
  const endpoint = new URL(request.url).origin + "/api/webhook";
  try {
    await subscribeAppToWaba(config);
    return ok(await health(config, endpoint));
  } catch (error) {
    return bad(
      error instanceof Error ? error.message : "Meta did not accept the subscription.",
      502
    );
  }
}
