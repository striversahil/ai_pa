import { graphRequest, MetaError } from "./meta";
import {
  normalizeAdAccountId,
  toMinorUnits,
  validateAdSetupInput,
  type ParsedLeadGen,
} from "./ads-utils";
import type {
  AdEntityLevel,
  AdSetupInput,
  AdSetupResult,
  AdStatus,
  MetaAdsConfig,
  MetaAdsConnection,
} from "./ads-types";

export interface GraphCampaign {
  id: string;
  name: string;
  objective?: string;
  status?: string;
  effective_status?: string;
  daily_budget?: string | number;
  lifetime_budget?: string | number;
  special_ad_categories?: unknown;
  created_time?: string;
  updated_time?: string;
}

export interface GraphAdSet {
  id: string;
  name: string;
  campaign_id?: string;
  status?: string;
  effective_status?: string;
  daily_budget?: string | number;
  optimization_goal?: string;
  billing_event?: string;
  destination_type?: string;
  targeting?: Record<string, unknown>;
  promoted_object?: Record<string, unknown>;
  start_time?: string;
  end_time?: string;
}

export interface GraphAd {
  id: string;
  name: string;
  adset_id?: string;
  campaign_id?: string;
  status?: string;
  effective_status?: string;
  creative?: { id?: string };
}

export interface GraphLeadForm {
  id: string;
  name: string;
  status?: string;
  questions?: unknown;
}

function adsPath(config: MetaAdsConfig): string {
  const accountId = normalizeAdAccountId(config.adAccountId);
  if (!accountId) {
    throw new MetaError("Add your Meta ad account ID in Settings before managing ads.", {
      title: "Ad account missing",
      httpStatus: 400,
    });
  }
  if (!config.accessToken) {
    throw new MetaError("Add a Meta access token in Settings to manage ads.", {
      title: "Access token missing",
      httpStatus: 400,
    });
  }
  return "act_" + accountId;
}

function pagePath(config: MetaAdsConfig): string {
  if (!config.pageId) {
    throw new MetaError("Add your Facebook Page ID in Settings for Meta Ads.", {
      title: "Page ID missing",
      httpStatus: 400,
    });
  }
  return encodeURIComponent(config.pageId);
}

export async function testAdsConnection(config: MetaAdsConfig): Promise<MetaAdsConnection> {
  const account = await graphRequest<{
    id?: string;
    name?: string;
    account_status?: number | string;
    currency?: string;
    timezone_name?: string;
  }>(
    config,
    adsPath(config) + "?fields=id,name,account_status,currency,timezone_name"
  );
  let pageName = "";
  let pageId = config.pageId;
  if (config.pageId) {
    const page = await graphRequest<{ id?: string; name?: string }>(
      config,
      pagePath(config) + "?fields=id,name"
    );
    pageName = page.name || "";
    pageId = page.id || config.pageId;
  }
  return {
    ok: true,
    adAccountId: account.id || normalizeAdAccountId(config.adAccountId),
    accountName: account.name || "Meta ad account",
    accountStatus: String(account.account_status ?? ""),
    currency: account.currency || "",
    timezone: account.timezone_name || "",
    pageId,
    pageName,
    graphVersion: config.graphVersion,
  };
}

export async function fetchMetaCampaigns(config: MetaAdsConfig): Promise<GraphCampaign[]> {
  const response = await graphRequest<{ data?: GraphCampaign[] }>(
    config,
    adsPath(config) +
      "/campaigns?fields=id,name,objective,status,effective_status,daily_budget,lifetime_budget,special_ad_categories,created_time,updated_time&limit=100"
  );
  return response.data || [];
}

export async function fetchMetaAdSets(config: MetaAdsConfig): Promise<GraphAdSet[]> {
  const response = await graphRequest<{ data?: GraphAdSet[] }>(
    config,
    adsPath(config) +
      "/adsets?fields=id,name,campaign_id,status,effective_status,daily_budget,optimization_goal,billing_event,destination_type,targeting,promoted_object,start_time,end_time&limit=200"
  );
  return response.data || [];
}

export async function fetchMetaAds(config: MetaAdsConfig): Promise<GraphAd[]> {
  const response = await graphRequest<{ data?: GraphAd[] }>(
    config,
    adsPath(config) +
      "/ads?fields=id,name,adset_id,campaign_id,status,effective_status,creative{id}&limit=200"
  );
  return response.data || [];
}

export async function fetchMetaLeadForms(config: MetaAdsConfig): Promise<GraphLeadForm[]> {
  const response = await graphRequest<{ data?: GraphLeadForm[] }>(
    config,
    pagePath(config) + "/leadgen_forms?fields=id,name,status,questions&limit=100"
  );
  return response.data || [];
}

export async function createMetaLeadForm(
  config: MetaAdsConfig,
  input: { name: string; customQuestion?: string; privacyPolicyUrl?: string }
): Promise<GraphLeadForm> {
  const name = input.name.trim().slice(0, 120);
  if (!name) throw new MetaError("Lead form name is required.", { httpStatus: 400 });
  const questions: Array<Record<string, unknown>> = [
    { type: "FULL_NAME", key: "full_name" },
    { type: "PHONE", key: "phone" },
    { type: "EMAIL", key: "email" },
  ];
  if (input.customQuestion?.trim()) {
    questions.push({ type: "CUSTOM", key: "question_1", label: input.customQuestion.trim().slice(0, 200) });
  }
  const body: Record<string, unknown> = {
    name,
    questions: JSON.stringify(questions),
  };
  if (input.privacyPolicyUrl?.trim()) body.privacy_policy_url = input.privacyPolicyUrl.trim();
  const created = await graphRequest<{ id: string }>(config, pagePath(config) + "/leadgen_forms", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return { id: created.id, name, status: "ACTIVE" };
}

function buildTargeting(input: AdSetupInput): Record<string, unknown> {
  const targeting: Record<string, unknown> = {
    geo_locations: { countries: input.countries },
    age_min: input.ageMin,
    age_max: input.ageMax,
  };
  if (input.gender === "MEN") targeting.genders = [1];
  if (input.gender === "WOMEN") targeting.genders = [2];
  return targeting;
}

function buildCreativeSpec(config: MetaAdsConfig, input: AdSetupInput, linkUrl: string) {
  const linkData: Record<string, unknown> = {
    message: input.message,
    link: linkUrl,
  };
  if (input.description) linkData.description = input.description;
  if (input.imageHash) linkData.image_hash = input.imageHash;
  if (input.mode === "LEAD_FORM") {
    if (input.headline) linkData.name = input.headline;
    linkData.call_to_action = {
      type: "SIGN_UP",
      value: { lead_gen_form_id: input.leadFormId },
    };
  } else if (input.mode === "WHATSAPP") {
    linkData.call_to_action = {
      type: "WHATSAPP_MESSAGE",
      value: { app_destination: "WHATSAPP" },
    };
  } else {
    if (input.headline) linkData.name = input.headline;
    linkData.call_to_action = { type: "LEARN_MORE" };
  }
  return { page_id: config.pageId, link_data: linkData };
}

/**
 * Creates the full paused-or-active hierarchy in Meta: campaign, ad set,
 * creative and ad. Budgets are converted from major units to minor units.
 */
export async function createMetaCampaignSetup(
  config: MetaAdsConfig,
  validated: AdSetupInput,
  creativeLink: string
): Promise<AdSetupResult> {
  const account = adsPath(config);
  pagePath(config); // ensures a Page ID exists before creating anything
  if (!config.accessToken) throw new MetaError("Meta Ads token is not configured.", { httpStatus: 400 });
  const objective =
    validated.mode === "LEAD_FORM"
      ? "OUTCOME_LEADS"
      : validated.mode === "WHATSAPP"
        ? "OUTCOME_ENGAGEMENT"
        : "OUTCOME_TRAFFIC";

  const campaign = await graphRequest<{ id: string }>(config, account + "/campaigns", {
    method: "POST",
    body: JSON.stringify({
      name: validated.campaignName,
      objective,
      special_ad_categories: [],
      buying_type: "AUCTION",
      status: validated.status,
    }),
  });

  const adSetBody: Record<string, unknown> = {
    name: validated.adSetName,
    campaign_id: campaign.id,
    billing_event: "IMPRESSIONS",
    daily_budget: toMinorUnits(validated.dailyBudget),
    status: validated.status,
    targeting: buildTargeting(validated),
  };
  if (validated.mode === "LEAD_FORM") {
    adSetBody.optimization_goal = "LEAD_GENERATION";
    adSetBody.destination_type = "ON_AD";
    adSetBody.promoted_object = { page_id: config.pageId };
  } else if (validated.mode === "WHATSAPP") {
    adSetBody.optimization_goal = "CONVERSATIONS";
    adSetBody.destination_type = "WHATSAPP";
    adSetBody.promoted_object = {
      page_id: config.pageId,
      ...(validated.whatsappPhone ? { whatsapp_phone_number: validated.whatsappPhone } : {}),
    };
  } else {
    adSetBody.optimization_goal = "LINK_CLICKS";
    adSetBody.destination_type = "WEBSITE";
  }
  const adSet = await graphRequest<{ id: string }>(config, account + "/adsets", {
    method: "POST",
    body: JSON.stringify(adSetBody),
  });

  const creativeBody: Record<string, unknown> = {
    name: validated.adName + " · Creative",
    object_story_spec: buildCreativeSpec(
      config,
      validated,
      validated.mode === "WHATSAPP"
        ? "https://api.whatsapp.com/send" +
            (validated.whatsappPhone ? "?phone=" + validated.whatsappPhone : "")
        : creativeLink
    ),
  };
  const creative = await graphRequest<{ id: string }>(config, account + "/adcreatives", {
    method: "POST",
    body: JSON.stringify(creativeBody),
  });

  const ad = await graphRequest<{ id: string }>(config, account + "/ads", {
    method: "POST",
    body: JSON.stringify({
      name: validated.adName,
      adset_id: adSet.id,
      creative: { creative_id: creative.id },
      status: validated.status,
    }),
  });

  return {
    campaignId: campaign.id,
    adSetId: adSet.id,
    creativeId: creative.id,
    adId: ad.id,
    trackingLinkId: null,
    trackingSlug: null,
    trackingUrl: null,
  };
}

export async function updateMetaAdStatus(
  config: MetaAdsConfig,
  level: AdEntityLevel,
  id: string,
  status: AdStatus
): Promise<{ id: string; status: AdStatus }> {
  adsPath(config);
  if (!id || !/^[0-9A-Za-z_-]+$/.test(id)) {
    throw new MetaError("Invalid Meta object id.", { httpStatus: 400 });
  }
  if (!["campaign", "adset", "ad"].includes(level)) {
    throw new MetaError("Unknown Meta Ads entity level.", { httpStatus: 400 });
  }
  await graphRequest<{ success?: boolean }>(config, encodeURIComponent(id), {
    method: "POST",
    body: JSON.stringify({ status }),
  });
  return { id, status };
}

export async function fetchLeadGenData(
  config: MetaAdsConfig,
  leadgenId: string
): Promise<Record<string, unknown>> {
  return graphRequest<Record<string, unknown>>(
    config,
    encodeURIComponent(leadgenId) +
      "?fields=id,created_time,ad_id,adset_id,campaign_id,form_id,field_data,platform,is_organic"
  );
}

export async function sendMetaEvents(
  config: MetaAdsConfig,
  payload: unknown
): Promise<{ events_received?: number }> {
  if (!config.pixelId) {
    throw new MetaError("Add a Meta pixel/dataset ID in Settings to send conversion events.", {
      httpStatus: 400,
    });
  }
  return graphRequest<{ events_received?: number }>(
    config,
    encodeURIComponent(config.pixelId) + "/events",
    { method: "POST", body: JSON.stringify(payload) }
  );
}

export function parseSetupBody(body: unknown): AdSetupInput {
  const result = validateAdSetupInput(body);
  if (!result.ok || !result.value) throw new MetaError(result.error || "Invalid ad setup.", { httpStatus: 400 });
  return result.value;
}

export type { ParsedLeadGen };
