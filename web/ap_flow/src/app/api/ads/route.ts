import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { getMetaAdsSettings } from "@/lib/settings";
import {
  getAdsDaily,
  getAdsStats,
  getLastAdsSyncedAt,
  listMetaResponses,
  listStoredAds,
  listStoredAdSets,
  listStoredCampaigns,
} from "@/lib/ads-store";
import { listRecentTrackingEvents, listTrackingLinks } from "@/lib/tracking";
import type { AdsOverview, MetaResponseType } from "@/lib/ads-types";

export const dynamic = "force-dynamic";

const RESPONSE_TYPES: MetaResponseType[] = ["LEAD_AD", "CTWA", "LANDING_FORM"];

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const url = new URL(request.url);
  const typeRaw = (url.searchParams.get("type") || "ALL").toUpperCase();
  const type = (RESPONSE_TYPES as string[]).includes(typeRaw)
    ? (typeRaw as MetaResponseType)
    : "ALL";
  const origin = requestOrigin(request);
  const [config, campaigns, adsets, ads, responses, links, recentEvents, stats, daily, lastSyncedAt] =
    await Promise.all([
      getMetaAdsSettings(),
      listStoredCampaigns(),
      listStoredAdSets(),
      listStoredAds(),
      listMetaResponses(100, type),
      listTrackingLinks(origin),
      listRecentTrackingEvents(40),
      getAdsStats(),
      getAdsDaily(14),
      getLastAdsSyncedAt(),
    ]);
  const overview: AdsOverview = {
    connection: {
      configured: Boolean(config.adAccountId && config.accessToken && config.pageId),
      adAccountId: config.adAccountId,
      pageId: config.pageId,
      pixelId: config.pixelId,
      hasToken: Boolean(config.accessToken),
      usingMainToken: config.usingMainToken,
      graphVersion: config.graphVersion,
    },
    campaigns,
    adsets,
    ads,
    responses,
    links,
    recentEvents,
    stats,
    daily,
    lastSyncedAt,
  };
  return ok({ overview });
}
