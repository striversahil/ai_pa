import type {
  AdSetupInput,
  AdSetupMode,
  AdSetupValidation,
  AdStatus,
  MetaResponseType,
} from "./ads-types";

export const RESPONSE_TYPE_LABELS: Record<MetaResponseType, string> = {
  LEAD_AD: "Lead ad form",
  CTWA: "Click-to-WhatsApp",
  LANDING_FORM: "Landing form",
};

export const TRACKING_EVENT_TYPES = [
  "CLICK",
  "PAGE_VIEW",
  "FORM_SUBMIT",
  "LEAD",
  "WHATSAPP_CLICK",
  "CONVERSION",
] as const;

export type TrackingEventType = (typeof TRACKING_EVENT_TYPES)[number];

export function normalizeTrackingEvent(value: unknown): TrackingEventType | null {
  const raw = String(value || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (raw === "PAGEVIEW" || raw === "VIEW") return "PAGE_VIEW";
  if (raw === "SUBMIT" || raw === "FORM") return "FORM_SUBMIT";
  if (raw === "WHATSAPP" || raw === "WA_CLICK") return "WHATSAPP_CLICK";
  if (raw === "PURCHASE" || raw === "SALE") return "CONVERSION";
  return (TRACKING_EVENT_TYPES as readonly string[]).includes(raw) ? (raw as TrackingEventType) : null;
}

/** Meta ad account IDs are numeric. Accept `act_123` or `123` and keep digits. */
export function normalizeAdAccountId(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replace(/^act_/i, "")
    .replace(/\D/g, "");
}

/** Meta budgets are in the account currency's minor unit (paise, cents). */
export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * 100);
}

export function minorToMajor(value: number | string | null | undefined): number {
  const number = Number(value || 0);
  return Number.isFinite(number) ? number / 100 : 0;
}

function textValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) {
    return value
      .map((item) => textValue(item))
      .filter(Boolean)
      .join(", ")
      .trim();
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }
  return String(value).trim();
}

export function humanizeKey(key: string): string {
  const clean = key.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return "Answer";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function normalizeFieldKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

export interface LeadGenAnswer {
  key: string;
  label: string;
  value: string;
}

export interface ParsedLeadGen {
  name: string;
  phone: string;
  email: string;
  company: string;
  description: string;
  customs: Record<string, string>;
  answers: LeadGenAnswer[];
}

const NAME_KEYS = ["full_name", "name", "your_name", "contact_name", "customer_name"];
const FIRST_KEYS = ["first_name", "fname", "given_name"];
const LAST_KEYS = ["last_name", "lname", "family_name", "surname"];
const PHONE_KEYS = [
  "phone",
  "phone_number",
  "mobile",
  "mobile_number",
  "whatsapp",
  "whatsapp_number",
  "contact_number",
  "work_phone",
  "cell",
  "cellphone",
];
const EMAIL_KEYS = ["email", "email_address", "work_email", "e_mail"];
const COMPANY_KEYS = ["company", "company_name", "business_name", "organization", "organisation"];
const IGNORED_KEYS = new Set(["custom_disclaimer_responses", "disclaimer_responses", "id"]);

/**
 * Turns Meta Lead Ads `field_data` into contacts and readable custom answers.
 * Handles standard fields as well as custom questions in any order.
 */
export function parseLeadGenData(raw: unknown): ParsedLeadGen {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fields = Array.isArray(source.field_data) ? source.field_data : [];
  const entries: LeadGenAnswer[] = [];
  for (const field of fields) {
    if (!field || typeof field !== "object") continue;
    const item = field as { name?: unknown; values?: unknown };
    const key = normalizeFieldKey(String(item.name || ""));
    if (!key) continue;
    const value = textValue(item.values).slice(0, 2000);
    entries.push({ key, label: humanizeKey(key), value });
  }
  const byKey = new Map<string, string>();
  for (const entry of entries) {
    if (!byKey.has(entry.key) && entry.value) byKey.set(entry.key, entry.value);
  }
  const pick = (keys: string[]): string => {
    for (const key of keys) {
      const value = byKey.get(key);
      if (value) return value;
    }
    return "";
  };

  let name = pick(NAME_KEYS);
  if (!name) {
    const first = pick(FIRST_KEYS);
    const last = pick(LAST_KEYS);
    name = [first, last].filter(Boolean).join(" ").trim();
  }
  const phone = pick(PHONE_KEYS).replace(/\s+/g, " ").slice(0, 40);
  const email = pick(EMAIL_KEYS).toLowerCase().slice(0, 160);
  const company = pick(COMPANY_KEYS).slice(0, 160);

  const standardKeys = new Set([
    ...NAME_KEYS,
    ...FIRST_KEYS,
    ...LAST_KEYS,
    ...PHONE_KEYS,
    ...EMAIL_KEYS,
    ...COMPANY_KEYS,
    ...Array.from(IGNORED_KEYS),
  ]);
  const customs: Record<string, string> = {};
  const lines: string[] = [];
  for (const entry of entries) {
    if (standardKeys.has(entry.key) || !entry.value) continue;
    if (customs[entry.key] === undefined) {
      customs[entry.key] = entry.value;
      lines.push(entry.label + ": " + entry.value);
    }
  }
  return {
    name: name.slice(0, 160),
    phone,
    email,
    company,
    description: lines.join("\n").slice(0, 4000),
    customs,
    answers: entries,
  };
}

export interface ParsedReferral {
  adId: string;
  ctwaClid: string;
  headline: string;
  body: string;
  sourceUrl: string;
  sourceType: string;
  mediaType: string;
}

/** Extracts the Click-to-WhatsApp attribution embedded on inbound messages. */
export function parseReferral(referral: unknown): ParsedReferral | null {
  if (!referral || typeof referral !== "object") return null;
  const value = referral as Record<string, unknown>;
  const context = (value.ads_context_data || {}) as Record<string, unknown>;
  const adId = textValue(value.source_id).slice(0, 80);
  const ctwaClid = textValue(value.ctwa_clid).slice(0, 500);
  const headline = (textValue(value.headline) || textValue(context.ad_title)).slice(0, 300);
  const body = textValue(value.body).slice(0, 1000);
  const sourceUrl = textValue(value.source_url).slice(0, 1000);
  const sourceType = textValue(value.source_type).slice(0, 40);
  const mediaType = textValue(value.media_type).slice(0, 40);
  if (!ctwaClid && !adId && !headline && !sourceUrl) return null;
  return { adId, ctwaClid, headline, body, sourceUrl, sourceType, mediaType };
}

function unixSeconds(value: Date | number | string | null | undefined): number {
  if (value instanceof Date) return Math.floor(value.getTime() / 1000);
  if (typeof value === "number") return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  const parsed = value ? new Date(value) : new Date();
  return Number.isNaN(parsed.getTime()) ? Math.floor(Date.now() / 1000) : Math.floor(parsed.getTime() / 1000);
}

/** Conversions API for Business Messaging payload for a CTWA click id. */
export function buildCtwaCapiPayload(args: {
  eventName: string;
  eventTime?: Date | number | string | null;
  wabaId: string;
  ctwaClid: string;
  eventId?: string;
  value?: number | null;
  currency?: string | null;
}) {
  const event: Record<string, unknown> = {
    event_name: args.eventName,
    event_time: unixSeconds(args.eventTime),
    action_source: "business_messaging",
    messaging_channel: "whatsapp",
    user_data: {
      whatsapp_business_account_id: args.wabaId,
      ctwa_clid: args.ctwaClid,
    },
  };
  if (args.eventId) event.event_id = args.eventId;
  if (typeof args.value === "number" && Number.isFinite(args.value)) {
    event.custom_data = { currency: (args.currency || "INR").toUpperCase(), value: args.value };
  }
  return { data: [event] };
}

export function deriveConversionEvent(status: string | null | undefined): string | null {
  const value = String(status || "").toUpperCase();
  if (value === "QUALIFIED") return "QualifiedLead";
  if (value === "WON") return "Purchase";
  return null;
}

export interface TrackingParams {
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  fbclid?: string | null;
}

export function extractTrackingParams(
  source: URLSearchParams | Record<string, unknown> | null | undefined
): TrackingParams {
  const get = (key: string): string | null => {
    if (!source) return null;
    if (source instanceof URLSearchParams) return source.get(key);
    const value = (source as Record<string, unknown>)[key];
    return value === null || value === undefined ? null : textValue(value).slice(0, 300);
  };
  const clean = (value: string | null): string | null => {
    const trimmed = String(value || "").trim().slice(0, 300);
    return trimmed || null;
  };
  return {
    utm_source: clean(get("utm_source")),
    utm_medium: clean(get("utm_medium")),
    utm_campaign: clean(get("utm_campaign")),
    utm_content: clean(get("utm_content")),
    utm_term: clean(get("utm_term")),
    fbclid: clean(get("fbclid")),
  };
}

/** Builds the landing URL from a tracking link, query overrides and a session id. */
export function buildTrackingDestination(
  destinationUrl: string,
  linkDefaults: TrackingParams,
  incoming: TrackingParams,
  link?: { slug: string; sessionId: string }
): string {
  const url = new URL(destinationUrl);
  const merged: TrackingParams = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"] as const) {
    const value = incoming[key] || linkDefaults[key] || null;
    if (value) merged[key] = value;
  }
  for (const [key, value] of Object.entries(merged)) {
    if (value) url.searchParams.set(key, value);
  }
  if (link) {
    url.searchParams.set("apf_sid", link.sessionId);
    url.searchParams.set("apf_link", link.slug);
  }
  return url.toString();
}

function cleanString(value: unknown, max = 300): string {
  return String(value ?? "").trim().slice(0, max);
}

/** Validates and normalises the Meta Ads setup wizard payload. */
export function validateAdSetupInput(body: unknown): AdSetupValidation {
  if (!body || typeof body !== "object") return { ok: false, error: "Send ad setup as JSON." };
  const raw = body as Record<string, unknown>;
  const modeRaw = cleanString(raw.mode, 20).toUpperCase();
  if (modeRaw !== "LEAD_FORM" && modeRaw !== "WHATSAPP" && modeRaw !== "LANDING") {
    return { ok: false, error: "Choose a campaign destination: lead form, WhatsApp or landing page." };
  }
  const mode = modeRaw as AdSetupMode;
  const campaignName = cleanString(raw.campaignName, 120);
  if (!campaignName) return { ok: false, error: "Campaign name is required." };
  const statusRaw = cleanString(raw.status, 10).toUpperCase();
  const status: AdStatus = statusRaw === "ACTIVE" ? "ACTIVE" : "PAUSED";
  const dailyBudget = Number(raw.dailyBudget);
  if (!Number.isFinite(dailyBudget) || dailyBudget <= 0) {
    return { ok: false, error: "Daily budget must be greater than zero." };
  }
  if (dailyBudget < 1) return { ok: false, error: "Daily budget is too small." };
  const message = cleanString(raw.message, 2000);
  if (!message) return { ok: false, error: "Primary text is required for the ad creative." };
  const countrySource = Array.isArray(raw.countries)
    ? raw.countries
    : typeof raw.countries === "string"
      ? raw.countries.split(/[,\s]+/)
      : ["IN"];
  const countries = Array.from(
    new Set(
      countrySource
        .map((item) => cleanString(item, 4).toUpperCase())
        .filter((item) => /^[A-Z]{2}$/.test(item))
    )
  );
  if (countries.length === 0) return { ok: false, error: "Add at least one two-letter country code." };
  const ageMin = raw.ageMin === undefined || raw.ageMin === "" ? 18 : Number(raw.ageMin);
  const ageMax = raw.ageMax === undefined || raw.ageMax === "" ? 65 : Number(raw.ageMax);
  if (!Number.isInteger(ageMin) || !Number.isInteger(ageMax) || ageMin < 18 || ageMax > 65 || ageMin > ageMax) {
    return { ok: false, error: "Age range must be between 18 and 65 with min <= max." };
  }
  const genderRaw = cleanString(raw.gender || "ALL", 10).toUpperCase();
  if (genderRaw !== "ALL" && genderRaw !== "MEN" && genderRaw !== "WOMEN") {
    return { ok: false, error: "Choose all, men or women for gender." };
  }
  const leadFormId = cleanString(raw.leadFormId, 80);
  const destinationUrl = cleanString(raw.destinationUrl, 1000);
  const trackingLinkId = cleanString(raw.trackingLinkId, 80);
  if (mode === "LEAD_FORM" && !leadFormId) {
    return { ok: false, error: "Lead form ID is required for lead form ads." };
  }
  if (mode === "LANDING") {
    if (!destinationUrl && !trackingLinkId) {
      return { ok: false, error: "Destination URL is required for landing page ads." };
    }
    if (destinationUrl) {
      try {
        const parsed = new URL(destinationUrl);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("protocol");
      } catch {
        return { ok: false, error: "Destination URL must start with https:// or http://." };
      }
    }
  }
  const value: AdSetupInput = {
    mode,
    campaignName,
    adSetName: cleanString(raw.adSetName, 120) || campaignName + " · Ad set",
    adName: cleanString(raw.adName, 120) || campaignName + " · Ad",
    dailyBudget: Math.round(dailyBudget * 100) / 100,
    status,
    countries,
    ageMin,
    ageMax,
    gender: genderRaw as AdSetupInput["gender"],
    leadFormId,
    message,
    headline: cleanString(raw.headline, 300) || campaignName,
    description: cleanString(raw.description, 300),
    imageHash: cleanString(raw.imageHash, 200),
    destinationUrl,
    trackingLinkId,
    whatsappPhone: cleanString(raw.whatsappPhone, 30).replace(/\D/g, ""),
  };
  return { ok: true, value };
}
