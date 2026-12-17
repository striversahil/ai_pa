import { randomBytes } from "node:crypto";
import { q } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import { envValue } from "./env";
import { isValidEmail, normalizeDomain, normalizeEmail, normalizeEmailSettingsInput } from "./email-utils";
import type { EmailConfig, EmailSettingsInput, PublicEmailSettings } from "./email-types";

interface StoredEmail {
  fromName: string;
  fromEmail: string;
  replyTo: string;
  domain: string;
  dkimSelector: string;
  footerAddress: string;
  minuteLimit: number;
  dailyLimit: number;
  warmupEnabled: boolean;
  warmupStartAt: string;
  warmupStartLimit: number;
  warmupIncrement: number;
  webhookSecretEnc: string | null;
}

function defaults(): StoredEmail {
  const envFrom = normalizeEmail(envValue("EMAIL_FROM_EMAIL") || "");
  return {
    fromName: envValue("EMAIL_FROM_NAME") || "ap_flow",
    fromEmail: isValidEmail(envFrom) ? envFrom : "",
    replyTo: "",
    domain: normalizeDomain(envValue("EMAIL_DOMAIN") || ""),
    dkimSelector: "cf-bounce",
    footerAddress: envValue("EMAIL_FOOTER_ADDRESS") || "",
    minuteLimit: 20,
    dailyLimit: 500,
    warmupEnabled: true,
    warmupStartAt: "",
    warmupStartLimit: 20,
    warmupIncrement: 20,
    webhookSecretEnc: null,
  };
}

function toConfig(stored: StoredEmail, webhookSecret?: string | null): EmailConfig {
  return {
    fromName: stored.fromName || "",
    fromEmail: stored.fromEmail || "",
    replyTo: stored.replyTo || "",
    domain: stored.domain || "",
    dkimSelector: stored.dkimSelector || "cf-bounce",
    footerAddress: stored.footerAddress || "",
    minuteLimit: Number(stored.minuteLimit) || 20,
    dailyLimit: Number(stored.dailyLimit) || 500,
    warmupEnabled: stored.warmupEnabled !== false,
    warmupStartAt: stored.warmupStartAt || "",
    warmupStartLimit: Number(stored.warmupStartLimit) || 20,
    warmupIncrement: Number(stored.warmupIncrement) || 20,
    webhookSecret: webhookSecret ?? "",
  };
}

async function readStored(): Promise<StoredEmail> {
  const result = await q<{ value: Partial<StoredEmail> }>("SELECT value FROM settings WHERE key = 'email'");
  const row = result.rows[0];
  return { ...defaults(), ...(row?.value || {}) };
}

async function writeStored(stored: StoredEmail): Promise<void> {
  await q(
    "INSERT INTO settings(key, value, updated_at) VALUES('email', $1, CURRENT_TIMESTAMP) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP",
    [JSON.stringify(stored)]
  );
}

export async function getEmailConfig(): Promise<EmailConfig> {
  const stored = await readStored();
  if (!stored.webhookSecretEnc) {
    stored.webhookSecretEnc = encryptSecret(randomBytes(24).toString("hex"));
    await writeStored(stored);
  }
  return toConfig(stored, decryptSecret(stored.webhookSecretEnc));
}

export async function getPublicEmailSettings(): Promise<PublicEmailSettings> {
  const config = await getEmailConfig();
  return {
    fromName: config.fromName,
    fromEmail: config.fromEmail,
    replyTo: config.replyTo,
    domain: config.domain,
    dkimSelector: config.dkimSelector,
    footerAddress: config.footerAddress,
    minuteLimit: config.minuteLimit,
    dailyLimit: config.dailyLimit,
    warmupEnabled: config.warmupEnabled,
    warmupStartAt: config.warmupStartAt,
    warmupStartLimit: config.warmupStartLimit,
    warmupIncrement: config.warmupIncrement,
    hasWebhookSecret: Boolean(config.webhookSecret),
  };
}

export async function saveEmailSettings(input: EmailSettingsInput): Promise<PublicEmailSettings> {
  if (!input || typeof input !== "object") throw new Error("Send email settings as JSON.");
  const stored = await readStored();
  if (!stored.webhookSecretEnc) stored.webhookSecretEnc = encryptSecret(randomBytes(24).toString("hex"));
  const current = toConfig(stored, "configured");
  const next = normalizeEmailSettingsInput(input, current);
  const updated: StoredEmail = {
    fromName: next.fromName,
    fromEmail: next.fromEmail,
    replyTo: next.replyTo,
    domain: next.domain,
    dkimSelector: next.dkimSelector,
    footerAddress: next.footerAddress,
    minuteLimit: next.minuteLimit,
    dailyLimit: next.dailyLimit,
    warmupEnabled: next.warmupEnabled,
    warmupStartAt: next.warmupStartAt,
    warmupStartLimit: next.warmupStartLimit,
    warmupIncrement: next.warmupIncrement,
    webhookSecretEnc: stored.webhookSecretEnc,
  };
  await writeStored(updated);
  return getPublicEmailSettings();
}

export function isEmailSenderConfigured(config: EmailConfig): boolean {
  return Boolean(config.fromEmail && config.domain);
}
