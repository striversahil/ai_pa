import { q } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import { envValue } from "./env";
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
