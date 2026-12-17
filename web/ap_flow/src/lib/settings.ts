import { q } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import { envValue } from "./env";
import { normalizeAdAccountId } from "./ads-utils";
import { getPublicEmailSettings } from "./email-settings";
import type { MetaAdsConfig, PublicMetaAdsSettings } from "./ads-types";
import type { MetaConfig, PublicSettings, SendingSettings } from "./types";

interface StoredMeta {
  wabaId: string;
  phoneNumberId: string;
  appId: string;
  graphVersion: string;
  verifyToken: string;
  accessTokenEnc: string | null;
  appSecretEnc: string | null;
}

interface MetaInput {
  wabaId?: string;
  phoneNumberId?: string;
  appId?: string;
  graphVersion?: string;
  verifyToken?: string;
  accessToken?: string;
  appSecret?: string;
  clearToken?: boolean;
}

function defaults(): StoredMeta {
  return {
    wabaId: envValue("META_WABA_ID") || "",
    phoneNumberId: envValue("META_PHONE_NUMBER_ID") || "",
    appId: envValue("META_APP_ID") || "",
    graphVersion: envValue("META_GRAPH_VERSION") || "v27.0",
    verifyToken: envValue("META_VERIFY_TOKEN") || "ap-flow-verify",
    accessTokenEnc: envValue("META_ACCESS_TOKEN") ? encryptSecret(envValue("META_ACCESS_TOKEN")) : null,
    appSecretEnc: envValue("META_APP_SECRET") ? encryptSecret(envValue("META_APP_SECRET")) : null,
  };
}

async function storedMeta(): Promise<StoredMeta> {
  const result = await q("SELECT value FROM settings WHERE key = 'meta'");
  const row = result.rows[0] as { value: StoredMeta } | undefined;
  if (!row) return defaults();
  return { ...defaults(), ...row.value };
}

export async function getMetaSettings(): Promise<MetaConfig> {
  const stored = await storedMeta();
  return {
    wabaId: stored.wabaId,
    phoneNumberId: stored.phoneNumberId,
    appId: stored.appId,
    graphVersion: stored.graphVersion || "v27.0",
    verifyToken: stored.verifyToken || "ap-flow-verify",
    accessToken: decryptSecret(stored.accessTokenEnc),
    appSecret: decryptSecret(stored.appSecretEnc),
  };
}

export async function getSendingSettings(): Promise<SendingSettings> {
  const result = await q("SELECT value FROM settings WHERE key = 'sending'");
  const row = result.rows[0] as { value: Partial<SendingSettings> } | undefined;
  return {
    defaultCountry: row?.value?.defaultCountry || envValue("DEFAULT_COUNTRY") || "IN",
    maxRate: Number(row?.value?.maxRate || 20),
  };
}

export async function getPublicSettings(): Promise<PublicSettings> {
  const meta = await getMetaSettings();
  const sending = await getSendingSettings();
  const metaAds = await getPublicMetaAds(meta);
  const email = await getPublicEmailSettings();
  return {
    meta: {
      wabaId: meta.wabaId,
      phoneNumberId: meta.phoneNumberId,
      appId: meta.appId,
      graphVersion: meta.graphVersion,
      hasToken: Boolean(meta.accessToken),
      hasAppSecret: Boolean(meta.appSecret),
      verifyToken: meta.verifyToken,
      tokenPreview: meta.accessToken ? meta.accessToken.slice(-4) : "",
    },
    metaAds,
    email,
    sending,
  };
}

export async function saveMetaSettings(input: MetaInput): Promise<void> {
  const current = await storedMeta();
  const next: StoredMeta = {
    ...current,
    wabaId: input.wabaId ?? current.wabaId,
    phoneNumberId: input.phoneNumberId ?? current.phoneNumberId,
    appId: input.appId ?? current.appId,
    graphVersion: input.graphVersion ?? current.graphVersion,
    verifyToken: input.verifyToken ?? current.verifyToken,
  };
  if (input.clearToken) {
    next.accessTokenEnc = null;
  } else if (input.accessToken && input.accessToken.trim()) {
    next.accessTokenEnc = encryptSecret(input.accessToken.trim());
  }
  if (input.appSecret && input.appSecret.trim()) {
    next.appSecretEnc = encryptSecret(input.appSecret.trim());
  }
  await q(
    "INSERT INTO settings(key, value, updated_at) VALUES('meta', $1, CURRENT_TIMESTAMP) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
    [JSON.stringify(next)]
  );
}

interface StoredMetaAds {
  adAccountId: string;
  pageId: string;
  pixelId: string;
  businessId: string;
  accessTokenEnc: string | null;
}

export interface MetaAdsInput {
  adAccountId?: string;
  pageId?: string;
  pixelId?: string;
  businessId?: string;
  accessToken?: string;
  clearToken?: boolean;
}

function adsDefaults(): StoredMetaAds {
  return {
    adAccountId: normalizeAdAccountId(envValue("META_AD_ACCOUNT_ID")),
    pageId: envValue("META_PAGE_ID") || "",
    pixelId: envValue("META_PIXEL_ID") || "",
    businessId: envValue("META_BUSINESS_ID") || "",
    accessTokenEnc: envValue("META_ADS_ACCESS_TOKEN")
      ? encryptSecret(envValue("META_ADS_ACCESS_TOKEN"))
      : null,
  };
}

async function storedMetaAds(): Promise<StoredMetaAds> {
  const result = await q("SELECT value FROM settings WHERE key = 'meta_ads'");
  const row = result.rows[0] as { value: Partial<StoredMetaAds> } | undefined;
  const defaults = adsDefaults();
  if (!row) return defaults;
  return {
    adAccountId: row.value.adAccountId ?? defaults.adAccountId,
    pageId: row.value.pageId ?? defaults.pageId,
    pixelId: row.value.pixelId ?? defaults.pixelId,
    businessId: row.value.businessId ?? defaults.businessId,
    accessTokenEnc: row.value.accessTokenEnc === undefined ? defaults.accessTokenEnc : row.value.accessTokenEnc,
  };
}

async function getPublicMetaAds(meta?: MetaConfig): Promise<PublicMetaAdsSettings> {
  const main = meta || (await getMetaSettings());
  const stored = await storedMetaAds();
  const ownToken = decryptSecret(stored.accessTokenEnc);
  const hasMainToken = Boolean(main.accessToken);
  return {
    adAccountId: stored.adAccountId,
    pageId: stored.pageId,
    pixelId: stored.pixelId,
    businessId: stored.businessId,
    hasToken: Boolean(ownToken),
    hasMainToken,
    tokenPreview: (ownToken || main.accessToken || "").slice(-4),
  };
}

/**
 * Resolved Meta Ads connection config. Falls back to the main WhatsApp token
 * and App Secret when no dedicated ads token is stored.
 */
export async function getMetaAdsSettings(): Promise<MetaAdsConfig> {
  const meta = await getMetaSettings();
  const stored = await storedMetaAds();
  const ownToken = decryptSecret(stored.accessTokenEnc);
  return {
    adAccountId: stored.adAccountId,
    pageId: stored.pageId,
    pixelId: stored.pixelId,
    businessId: stored.businessId,
    graphVersion: meta.graphVersion || "v27.0",
    accessToken: ownToken || meta.accessToken,
    appSecret: meta.appSecret,
    usingMainToken: !ownToken && Boolean(meta.accessToken),
  };
}

export async function saveMetaAdsSettings(input: MetaAdsInput): Promise<void> {
  const current = await storedMetaAds();
  let adAccountId = current.adAccountId;
  if (input.adAccountId !== undefined) {
    const raw = input.adAccountId.trim();
    const normalized = normalizeAdAccountId(raw);
    if (raw && !normalized) throw new Error("Ad account ID must contain digits (e.g. 1234567890).");
    adAccountId = normalized;
  }
  const next: StoredMetaAds = {
    adAccountId,
    pageId: input.pageId !== undefined ? input.pageId.trim().slice(0, 80) : current.pageId,
    pixelId: input.pixelId !== undefined ? input.pixelId.trim().slice(0, 80) : current.pixelId,
    businessId: input.businessId !== undefined ? input.businessId.trim().slice(0, 80) : current.businessId,
    accessTokenEnc: current.accessTokenEnc,
  };
  if (input.clearToken) {
    next.accessTokenEnc = null;
  } else if (input.accessToken && input.accessToken.trim()) {
    next.accessTokenEnc = encryptSecret(input.accessToken.trim());
  }
  await q(
    "INSERT INTO settings(key, value, updated_at) VALUES('meta_ads', $1, CURRENT_TIMESTAMP) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
    [JSON.stringify(next)]
  );
}

export async function saveSendingSettings(input: Partial<SendingSettings>): Promise<void> {
  const current = await getSendingSettings();
  const next: SendingSettings = {
    defaultCountry: (input.defaultCountry || current.defaultCountry).toUpperCase(),
    maxRate: Math.max(1, Math.min(80, Number(input.maxRate || current.maxRate))),
  };
  await q(
    "INSERT INTO settings(key, value, updated_at) VALUES('sending', $1, CURRENT_TIMESTAMP) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
    [JSON.stringify(next)]
  );
}
