import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { getMetaAdsSettings } from "@/lib/settings";
import { syncMetaAdsState } from "@/lib/ads-store";

export const dynamic = "force-dynamic";

function errorStatus(error: unknown): number {
  const status = (error as { httpStatus?: number } | null)?.httpStatus;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 502;
}

export async function POST(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const config = await getMetaAdsSettings();
    const sync = await syncMetaAdsState(config);
    return ok({ sync });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not sync Meta Ads.";
    return bad(message, errorStatus(error));
  }
}
