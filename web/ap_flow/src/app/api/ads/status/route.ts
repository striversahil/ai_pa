import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { getMetaAdsSettings } from "@/lib/settings";
import { updateMetaAdStatus } from "@/lib/meta-ads-api";
import { updateLocalAdStatus } from "@/lib/ads-store";
import type { AdEntityLevel, AdStatus } from "@/lib/ads-types";

export const dynamic = "force-dynamic";

function errorStatus(error: unknown): number {
  const status = (error as { httpStatus?: number } | null)?.httpStatus;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 502;
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: { level?: unknown; id?: unknown; status?: unknown };
  try {
    body = (await request.json()) as { level?: unknown; id?: unknown; status?: unknown };
  } catch {
    return bad("Send status changes as JSON.");
  }
  const level = String(body.level || "").trim().toLowerCase();
  if (level !== "campaign" && level !== "adset" && level !== "ad") {
    return bad("Level must be campaign, adset or ad.");
  }
  const id = String(body.id || "").trim();
  if (!id) return bad("Meta object id is required.");
  const status = String(body.status || "").trim().toUpperCase();
  if (status !== "ACTIVE" && status !== "PAUSED") {
    return bad("Status must be ACTIVE or PAUSED.");
  }
  try {
    const config = await getMetaAdsSettings();
    const updated = await updateMetaAdStatus(config, level as AdEntityLevel, id, status as AdStatus);
    await updateLocalAdStatus(level as AdEntityLevel, updated.id, updated.status);
    return ok({ updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update the Meta Ads status.";
    return bad(message, errorStatus(error));
  }
}
