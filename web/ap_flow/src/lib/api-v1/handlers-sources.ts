import { NextResponse } from "next/server";
import { ApiError, apiOk, intQuery } from "../api-http";
import {
  createCustomSource,
  deleteCustomSource,
  getPublicLeadSource,
  listPublicLeadSources,
  rotateCustomSourceSecret,
  updateCustomSource,
} from "../lead-source-custom";
import { normalizeLeadSourceMapping, previewCustomPayload } from "../lead-source-utils";
import { isMarketplaceProvider, marketplaceInfo } from "../marketplace-catalog";
import { pullConnector } from "../marketplace-pull";
import { listMarketplaceConnectors, saveMarketplaceConnector, type ConnectorInput } from "../marketplaces";
import { getMetaAdsSettings } from "../settings";
import {
  createMetaLeadForm,
  createMetaCampaignSetup,
  fetchMetaLeadForms,
  parseSetupBody,
  testAdsConnection,
  updateMetaAdStatus,
} from "../meta-ads-api";
import { getAdsDaily, getAdsStats, getLastAdsSyncedAt, listMetaResponses, listStoredAds, listStoredAdSets, listStoredCampaigns, syncMetaAdsState, updateLocalAdStatus } from "../ads-store";
import { listRecentTrackingEvents, listTrackingLinks, createTrackingLink, deleteTrackingLink, getTrackingLink, trackingUrl, updateTrackingLink, type TrackingLinkInput } from "../tracking";
import type { AdEntityLevel, AdStatus, AdsOverview, MetaResponseType } from "../ads-types";
import { extractInlineSchedule, scheduleFromInline, validateInlineScheduleRequest } from "../scheduler/service";
import type { ApiRouteDef } from "./types";

async function listSources(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ sources: await listPublicLeadSources(ctx.origin) });
}

async function createSource(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ source: await createCustomSource(ctx.body as never, ctx.origin) }, 201);
}

async function getSource(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const source = await getPublicLeadSource(ctx.params.id, ctx.origin);
  if (!source) throw new ApiError("Lead source not found.", 404, "NOT_FOUND");
  return apiOk({ source });
}

async function patchSource(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ source: await updateCustomSource(ctx.params.id, ctx.body as never, ctx.origin) });
}

async function removeSource(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk(await deleteCustomSource(ctx.params.id));
}

async function rotateSource(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ source: await rotateCustomSourceSecret(ctx.params.id, ctx.origin) });
}

async function previewSource(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const preview = previewCustomPayload(ctx.body.payload, normalizeLeadSourceMapping(ctx.body.mapping));
  return apiOk({ preview });
}

async function listConnectors(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ connectors: await listMarketplaceConnectors(ctx.origin) });
}

async function saveConnector(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  if (!isMarketplaceProvider(ctx.params.provider)) throw new ApiError("Unknown marketplace provider.", 404, "NOT_FOUND");
  const connector = await saveMarketplaceConnector(ctx.params.provider, ctx.body as ConnectorInput, ctx.origin);
  return apiOk({ connector });
}

async function syncConnector(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const provider = ctx.params.provider;
  if (!isMarketplaceProvider(provider)) throw new ApiError("Unknown marketplace provider.", 404, "NOT_FOUND");
  const info = marketplaceInfo(provider);
  if (!info.pull) throw new ApiError(info.name + " does not support pull sync.", 400, "PULL_UNSUPPORTED");
  const result = await pullConnector(provider, { manual: true });
  if (result.skipped) {
    throw new ApiError(result.reason || "Sync skipped.", result.retryAt ? 429 : 409, "SYNC_SKIPPED", {
      retryAt: result.retryAt,
    });
  }
  if (!result.ok) throw new ApiError(result.reason || result.errors[0] || "Sync failed.", 502, "SYNC_FAILED", result);
  const connectors = await listMarketplaceConnectors(ctx.origin);
  const connector = connectors.find((item) => item.provider === provider) || null;
  return apiOk({ result, connector });
}

function errorStatus(error: unknown): number {
  const status = (error as { httpStatus?: number } | null)?.httpStatus;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 502;
}

async function adsOverviewHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const typeRaw = (ctx.query.get("type") || "ALL").toUpperCase();
  const allowed = ["LEAD_AD", "CTWA", "LANDING_FORM"];
  const type = allowed.includes(typeRaw) ? (typeRaw as MetaResponseType) : "ALL";
  const config = await getMetaAdsSettings();
  const [campaigns, adsets, ads, responses, links, recentEvents, stats, daily, lastSyncedAt] = await Promise.all([
    listStoredCampaigns(),
    listStoredAdSets(),
    listStoredAds(),
    listMetaResponses(100, type),
    listTrackingLinks(ctx.origin),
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
  return apiOk({ overview });
}

async function adsConnectionTest(): Promise<NextResponse> {
  return apiOk({ connection: await testAdsConnection(await getMetaAdsSettings()) });
}

async function adsSync(): Promise<NextResponse> {
  return apiOk({ sync: await syncMetaAdsState(await getMetaAdsSettings()) });
}

async function adsCreateCampaign(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const input = parseSetupBody(ctx.body);
  const scheduleRequested = extractInlineSchedule(ctx.body).requested;
  if (scheduleRequested) {
    validateInlineScheduleRequest(ctx.body, "ads.hierarchy.status");
    input.status = "PAUSED";
  }
  let creativeLink = input.destinationUrl;
  let linkId: string | null = null;
  let linkSlug: string | null = null;
  const config = await getMetaAdsSettings();
  if (input.mode === "LANDING") {
    if (input.trackingLinkId) {
      const existing = await getTrackingLink(input.trackingLinkId);
      if (!existing) throw new ApiError("Choose an existing tracking link or leave it blank.", 400, "TRACKING_LINK_NOT_FOUND");
      linkId = existing.id;
      linkSlug = existing.slug;
      creativeLink = trackingUrl(ctx.origin, existing.slug);
    } else {
      const link = await createTrackingLink(
        {
          name: (input.campaignName + " · landing").slice(0, 120),
          destinationUrl: input.destinationUrl,
          utmSource: "meta",
          utmMedium: "paid",
          utmCampaign: input.campaignName,
        },
        ctx.origin
      );
      linkId = link.id;
      linkSlug = link.slug;
      creativeLink = link.url;
    }
  }
  const result = await createMetaCampaignSetup(config, input, creativeLink);
  result.trackingLinkId = linkId;
  result.trackingSlug = linkSlug;
  result.trackingUrl = linkSlug ? trackingUrl(ctx.origin, linkSlug) : null;
  if (linkId) {
    await updateTrackingLink(linkId, {
      metaCampaignId: result.campaignId,
      metaAdsetId: result.adSetId,
      metaAdId: result.adId,
    });
  }
  let sync = null;
  try {
    sync = await syncMetaAdsState(config);
  } catch {
    // The hierarchy exists in Meta; the next sync will mirror it.
  }
  const schedule = await scheduleFromInline(ctx.body, {
    kind: "ads.hierarchy.status",
    payload: {
      campaignId: result.campaignId,
      adsetId: result.adSetId,
      adId: result.adId,
      status: "ACTIVE",
    },
    name: ctx.body.scheduleName ? String(ctx.body.scheduleName) : undefined,
    createdBy: ctx.key?.id || null,
  });
  return apiOk({ result, link: linkId ? await getTrackingLink(linkId) : null, sync, ...(schedule ? { schedule } : {}) }, 201);
}

async function adsStatus(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const level = String(ctx.body.level || "").trim().toLowerCase();
  if (level !== "campaign" && level !== "adset" && level !== "ad") {
    throw new ApiError("Level must be campaign, adset or ad.", 400, "INVALID_LEVEL");
  }
  const id = String(ctx.body.id || "").trim();
  if (!id) throw new ApiError("Meta object id is required.", 400, "ID_REQUIRED");
  const status = String(ctx.body.status || "").trim().toUpperCase();
  if (status !== "ACTIVE" && status !== "PAUSED") {
    throw new ApiError("Status must be ACTIVE or PAUSED.", 400, "INVALID_STATUS");
  }
  const schedule = await scheduleFromInline(ctx.body, {
    kind: "ads.status",
    payload: { level, id, status },
    name: ctx.body.scheduleName ? String(ctx.body.scheduleName) : undefined,
    createdBy: ctx.key?.id || null,
  });
  if (schedule) return apiOk({ schedule }, 201);
  try {
    const config = await getMetaAdsSettings();
    const updated = await updateMetaAdStatus(config, level as AdEntityLevel, id, status as AdStatus);
    await updateLocalAdStatus(level as AdEntityLevel, updated.id, updated.status);
    return apiOk({ updated });
  } catch (error) {
    throw new ApiError(
      error instanceof Error ? error.message : "Could not update the Meta Ads status.",
      errorStatus(error),
      "META_ERROR"
    );
  }
}

async function adsLeadFormsList(): Promise<NextResponse> {
  try {
    const forms = await fetchMetaLeadForms(await getMetaAdsSettings());
    return apiOk({ forms });
  } catch (error) {
    throw new ApiError(error instanceof Error ? error.message : "Could not load lead forms.", errorStatus(error), "META_ERROR");
  }
}

async function adsLeadFormsCreate(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  try {
    const form = await createMetaLeadForm(await getMetaAdsSettings(), {
      name: String(ctx.body.name || ""),
      customQuestion: ctx.body.customQuestion ? String(ctx.body.customQuestion) : undefined,
      privacyPolicyUrl: ctx.body.privacyPolicyUrl ? String(ctx.body.privacyPolicyUrl) : undefined,
    });
    return apiOk({ form }, 201);
  } catch (error) {
    throw new ApiError(error instanceof Error ? error.message : "Could not create lead form.", errorStatus(error), "META_ERROR");
  }
}

async function adsResponses(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const typeRaw = (ctx.query.get("type") || "ALL").toUpperCase();
  const type = ["LEAD_AD", "CTWA", "LANDING_FORM"].includes(typeRaw) ? (typeRaw as MetaResponseType) : "ALL";
  const limit = intQuery(ctx.query.get("limit"), 100, 1, 200);
  return apiOk({ responses: await listMetaResponses(limit, type) });
}

async function trackingLinksList(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ links: await listTrackingLinks(ctx.origin) });
}

async function trackingLinksCreate(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ link: await createTrackingLink(ctx.body as TrackingLinkInput, ctx.origin) }, 201);
}

async function trackingLinkPatch(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const link = await updateTrackingLink(ctx.params.id, ctx.body as TrackingLinkInput, ctx.origin);
  if (!link) throw new ApiError("Tracking link not found.", 404, "NOT_FOUND");
  return apiOk({ link });
}

async function trackingLinkDelete(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const removed = await deleteTrackingLink(ctx.params.id);
  if (!removed) throw new ApiError("Tracking link not found.", 404, "NOT_FOUND");
  return apiOk({ removed: true });
}

export const sourceRoutes: ApiRouteDef[] = [
  { method: "GET", path: "lead-sources", tag: "Lead Sources", summary: "List lead sources with lead counts", scope: "read", handler: listSources },
  { method: "POST", path: "lead-sources", tag: "Lead Sources", summary: "Create a custom website form source", scope: "sources:manage", handler: createSource },
  { method: "POST", path: "lead-sources/preview", tag: "Lead Sources", summary: "Preview how a sample payload maps to a lead", scope: "read", handler: previewSource },
  { method: "GET", path: "lead-sources/:id", tag: "Lead Sources", summary: "Get a custom lead source", scope: "read", handler: getSource },
  { method: "PATCH", path: "lead-sources/:id", tag: "Lead Sources", summary: "Update a custom lead source", scope: "sources:manage", handler: patchSource },
  { method: "DELETE", path: "lead-sources/:id", tag: "Lead Sources", summary: "Delete or archive a custom lead source", scope: "sources:manage", handler: removeSource },
  { method: "POST", path: "lead-sources/:id/rotate", tag: "Lead Sources", summary: "Rotate the source webhook secret", scope: "sources:manage", handler: rotateSource },
  { method: "GET", path: "marketplaces/connectors", tag: "Marketplaces", summary: "List marketplace connectors", scope: "read", handler: listConnectors },
  { method: "PUT", path: "marketplaces/connectors/:provider", tag: "Marketplaces", summary: "Configure a marketplace connector", scope: "sources:manage", handler: saveConnector },
  { method: "POST", path: "marketplaces/connectors/:provider/sync", tag: "Marketplaces", summary: "Run a manual marketplace pull sync", scope: "sources:manage", handler: syncConnector },
  { method: "GET", path: "ads", tag: "Meta Ads", summary: "Meta Ads overview (hierarchy, responses, tracking, stats)", scope: "read", handler: adsOverviewHandler },
  { method: "GET", path: "ads/connection", tag: "Meta Ads", summary: "Test the Meta Ads connection", scope: "read", handler: adsConnectionTest },
  { method: "POST", path: "ads/sync", tag: "Meta Ads", summary: "Sync campaigns, ad sets and ads from Meta", scope: "ads:write", handler: adsSync },
  { method: "POST", path: "ads/campaigns", tag: "Meta Ads", summary: "Create a Meta campaign, ad set, creative and ad", scope: "ads:write", handler: adsCreateCampaign },
  { method: "POST", path: "ads/status", tag: "Meta Ads", summary: "Pause or activate a campaign, ad set or ad", scope: "ads:write", handler: adsStatus },
  { method: "GET", path: "ads/lead-forms", tag: "Meta Ads", summary: "List Meta lead forms", scope: "read", handler: adsLeadFormsList },
  { method: "POST", path: "ads/lead-forms", tag: "Meta Ads", summary: "Create a Meta lead form", scope: "ads:write", handler: adsLeadFormsCreate },
  { method: "GET", path: "ads/responses", tag: "Meta Ads", summary: "List ad responses (lead ads, CTWA, landing forms)", scope: "read", handler: adsResponses },
  { method: "GET", path: "ads/tracking-links", tag: "Tracking", summary: "List tracking links", scope: "read", handler: trackingLinksList },
  { method: "POST", path: "ads/tracking-links", tag: "Tracking", summary: "Create a tracking link", scope: "ads:write", handler: trackingLinksCreate },
  { method: "PATCH", path: "ads/tracking-links/:id", tag: "Tracking", summary: "Update a tracking link", scope: "ads:write", handler: trackingLinkPatch },
  { method: "DELETE", path: "ads/tracking-links/:id", tag: "Tracking", summary: "Delete a tracking link", scope: "ads:write", handler: trackingLinkDelete },
];
