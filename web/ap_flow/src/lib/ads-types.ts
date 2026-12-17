export interface MetaAdsConfig {
  adAccountId: string;
  pageId: string;
  pixelId: string;
  businessId: string;
  graphVersion: string;
  accessToken: string;
  appSecret: string;
  /** True when no dedicated ads token is stored and the Meta token is used. */
  usingMainToken: boolean;
}

export interface PublicMetaAdsSettings {
  adAccountId: string;
  pageId: string;
  pixelId: string;
  businessId: string;
  hasToken: boolean;
  hasMainToken: boolean;
  tokenPreview: string;
}

export interface MetaAdsConnection {
  ok: boolean;
  adAccountId: string;
  accountName: string;
  accountStatus: string;
  currency: string;
  timezone: string;
  pageId: string;
  pageName: string;
  graphVersion: string;
}

export type AdSetupMode = "LEAD_FORM" | "WHATSAPP" | "LANDING";
export type AdEntityLevel = "campaign" | "adset" | "ad";
export type AdStatus = "ACTIVE" | "PAUSED";

export interface AdSetupInput {
  mode: AdSetupMode;
  campaignName: string;
  adSetName: string;
  adName: string;
  dailyBudget: number;
  status: AdStatus;
  countries: string[];
  ageMin: number;
  ageMax: number;
  gender: "ALL" | "MEN" | "WOMEN";
  leadFormId: string;
  message: string;
  headline: string;
  description: string;
  imageHash: string;
  destinationUrl: string;
  trackingLinkId: string;
  whatsappPhone: string;
}

export interface AdSetupValidation {
  ok: boolean;
  error?: string;
  value?: AdSetupInput;
}

export interface AdSetupResult {
  campaignId: string;
  adSetId: string;
  creativeId: string;
  adId: string;
  trackingLinkId: string | null;
  trackingSlug: string | null;
  trackingUrl: string | null;
}

export interface StoredAdCampaign {
  id: string;
  meta_id: string;
  name: string;
  objective: string | null;
  status: string | null;
  effective_status: string | null;
  daily_budget: number | null;
  lifetime_budget: number | null;
  special_ad_categories: unknown;
  created_time: string | null;
  synced_at: string;
}

export interface StoredAdSet {
  id: string;
  meta_id: string;
  campaign_meta_id: string;
  campaign_name?: string | null;
  name: string;
  status: string | null;
  effective_status: string | null;
  daily_budget: number | null;
  optimization_goal: string | null;
  billing_event: string | null;
  destination_type: string | null;
  targeting: Record<string, unknown>;
  start_time: string | null;
  end_time: string | null;
  synced_at: string;
}

export interface StoredAd {
  id: string;
  meta_id: string;
  adset_meta_id: string;
  campaign_meta_id: string | null;
  adset_name?: string | null;
  campaign_name?: string | null;
  name: string;
  status: string | null;
  effective_status: string | null;
  creative_id: string | null;
  synced_at: string;
}

export type MetaResponseType = "LEAD_AD" | "CTWA" | "LANDING_FORM";

export interface MetaAdResponseRecord {
  id: string;
  type: MetaResponseType;
  source: string;
  external_id: string | null;
  campaign_meta_id: string | null;
  adset_meta_id: string | null;
  ad_meta_id: string | null;
  form_id: string | null;
  ctwa_clid: string | null;
  campaign_name: string | null;
  ad_name: string | null;
  headline: string | null;
  landing_link_id: string | null;
  lead_id: string | null;
  contact_id: string | null;
  conversation_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  lead_title?: string | null;
  lead_status?: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
  contact_email?: string | null;
}

export interface TrackingLinkRecord {
  id: string;
  slug: string;
  name: string;
  destination_url: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  meta_campaign_id: string | null;
  meta_adset_id: string | null;
  meta_ad_id: string | null;
  enabled: boolean;
  clicks: number;
  leads: number;
  created_at: string;
  updated_at: string;
}

export interface PublicTrackingLink extends TrackingLinkRecord {
  url: string;
}

export interface TrackingEventRecord {
  id: string;
  link_id: string | null;
  slug: string | null;
  session_id: string | null;
  event_type: string;
  destination_url: string | null;
  landing_url: string | null;
  referrer: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  fbclid: string | null;
  ctwa_clid: string | null;
  lead_id: string | null;
  contact_id: string | null;
  metadata: Record<string, unknown>;
  user_agent: string | null;
  created_at: string;
}

export interface AdsStats {
  campaigns: number;
  adsets: number;
  ads: number;
  responses: number;
  leadAds: number;
  ctwa: number;
  landingForms: number;
  linkClicks: number;
  pageViews: number;
  formSubmits: number;
  whatsappClicks: number;
  trackingEvents: number;
}

export interface AdsDailyPoint {
  date: string;
  label: string;
  responses: number;
  visits: number;
}

export interface AdsOverview {
  connection: {
    configured: boolean;
    adAccountId: string;
    pageId: string;
    pixelId: string;
    hasToken: boolean;
    usingMainToken: boolean;
    graphVersion: string;
  };
  campaigns: StoredAdCampaign[];
  adsets: StoredAdSet[];
  ads: StoredAd[];
  responses: MetaAdResponseRecord[];
  links: PublicTrackingLink[];
  recentEvents: TrackingEventRecord[];
  stats: AdsStats;
  daily: AdsDailyPoint[];
  lastSyncedAt: string | null;
}
