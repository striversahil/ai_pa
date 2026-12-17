import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { getMetaAdsSettings } from "@/lib/settings";
import { createMetaCampaignSetup, parseSetupBody } from "@/lib/meta-ads-api";
import { syncMetaAdsState } from "@/lib/ads-store";
import { createTrackingLink, getTrackingLink, trackingUrl, updateTrackingLink } from "@/lib/tracking";
import type { AdSetupInput, AdSetupResult } from "@/lib/ads-types";

export const dynamic = "force-dynamic";

function errorStatus(error: unknown): number {
  const status = (error as { httpStatus?: number } | null)?.httpStatus;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 502;
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return bad("Send ad setup as JSON.");
  }
  let input: AdSetupInput;
  try {
    input = parseSetupBody(raw);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Invalid ad setup.", 400);
  }

  const origin = requestOrigin(request);
  let creativeLink = input.destinationUrl;
  let linkId: string | null = null;
  let linkSlug: string | null = null;

  try {
    const config = await getMetaAdsSettings();
    if (input.mode === "LANDING") {
      if (input.trackingLinkId) {
        const existing = await getTrackingLink(input.trackingLinkId);
        if (!existing) return bad("Choose an existing tracking link or leave it blank.", 400);
        linkId = existing.id;
        linkSlug = existing.slug;
        creativeLink = trackingUrl(origin, existing.slug);
      } else {
        const link = await createTrackingLink(
          {
            name: (input.campaignName + " · landing").slice(0, 120),
            destinationUrl: input.destinationUrl,
            utmSource: "meta",
            utmMedium: "paid",
            utmCampaign: input.campaignName,
          },
          origin
        );
        linkId = link.id;
        linkSlug = link.slug;
        creativeLink = link.url;
      }
    }

    const result: AdSetupResult = await createMetaCampaignSetup(config, input, creativeLink);
    result.trackingLinkId = linkId;
    result.trackingSlug = linkSlug;
    result.trackingUrl = linkSlug ? trackingUrl(origin, linkSlug) : null;

    if (linkId) {
      await updateTrackingLink(linkId, {
        metaCampaignId: result.campaignId,
        metaAdsetId: result.adSetId,
        metaAdId: result.adId,
      });
    }

    let sync: { campaigns: number; adsets: number; ads: number } | null = null;
    try {
      sync = await syncMetaAdsState(config);
    } catch {
      // The hierarchy exists in Meta; the next manual sync will mirror it.
    }
    return ok({ result, link: linkId ? await getTrackingLink(linkId) : null, sync }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the Meta Ads campaign.";
    return bad(message, errorStatus(error));
  }
}
