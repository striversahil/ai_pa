import type {
  EmailConfig,
  EmailLintWarning,
  EmailSettingsInput,
  EmailWarmupState,
  NormalizedEmailEvent,
} from "./email-types";

const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function normalizeEmail(value: string | null | undefined): string {
  return String(value || "").trim().toLowerCase();
}

export function isValidEmail(value: string | null | undefined): boolean {
  const email = normalizeEmail(value);
  if (!email || email.length > 254) return false;
  const local = email.slice(0, email.indexOf("@"));
  return local.length > 0 && local.length <= 64 && EMAIL_RE.test(email);
}

export function normalizeDomain(value: string | null | undefined): string {
  const raw = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split(":")[0]
    .replace(/^\.+|\.+$/g, "");
  return raw && DOMAIN_RE.test(raw) ? raw : "";
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, code: string) => String.fromCharCode(parseInt(code, 16)));
}

export function htmlToText(html: string): string {
  return decodeEntities(
    String(html || "")
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h[1-6]|table|section|article)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

function textToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((block) => "<p>" + escapeHtml(block.trim()).replace(/\n/g, "<br />") + "</p>")
    .join("\n");
}

export interface EmailContentInput {
  htmlBody: string;
  textBody: string;
  preheader?: string | null;
  unsubscribeUrl: string;
  footerAddress?: string | null;
}

export function buildEmailContent(input: EmailContentInput): { html: string; text: string } {
  const sourceHtml = input.htmlBody?.trim();
  const sourceText = input.textBody?.trim();
  const htmlBase = sourceHtml || textToHtml(sourceText || "");
  let text = sourceText || htmlToText(sourceHtml || "");
  let html = htmlBase;

  const preheader = String(input.preheader || "").replace(/\s+/g, " ").trim();
  if (preheader) {
    html =
      '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">' +
      escapeHtml(preheader) +
      "</div>" +
      html;
  }

  const address = String(input.footerAddress || "").trim();
  const footerHtml =
    '<div style="margin-top:28px;padding-top:14px;border-top:1px solid #e5e7eb;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b7280;">' +
    (address ? "<p style=\"margin:0 0 6px;\">" + escapeHtml(address) + "</p>" : "") +
    '<p style="margin:0;">Don&rsquo;t want these emails? <a href="' +
    escapeHtml(input.unsubscribeUrl) +
    '" style="color:#374151;text-decoration:underline;">Unsubscribe</a></p></div>';
  html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, footerHtml + "</body>") : html + footerHtml;

  const textFooter = [address, "Unsubscribe: " + input.unsubscribeUrl].filter(Boolean).join("\n");
  text = text + "\n\n---\n" + textFooter;
  return { html, text };
}

export function buildUnsubscribeUrl(origin: string, token: string): string {
  return origin.replace(/\/+$/, "") + "/api/email/unsubscribe?token=" + encodeURIComponent(token);
}

export function buildUnsubscribeHeaders(unsubscribeUrl: string): Record<string, string> {
  return {
    "List-Unsubscribe": "<" + unsubscribeUrl + ">",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

const SPAM_TERMS = [
  "act now",
  "limited time",
  "risk-free",
  "risk free",
  "guaranteed",
  "100% free",
  "free money",
  "urgent",
  "winner",
  "cash bonus",
];

/** Content linting is advisory only. Nothing here ever blocks a save or send. */
export function lintEmail(input: {
  subject: string;
  preheader?: string | null;
  htmlBody: string;
  textBody: string;
}): EmailLintWarning[] {
  const warnings: EmailLintWarning[] = [];
  const add = (level: EmailLintWarning["level"], code: string, message: string) =>
    warnings.push({ level, code, message });
  const subject = String(input.subject || "").trim();
  const preheader = String(input.preheader || "").trim();
  const html = String(input.htmlBody || "");
  const text = String(input.textBody || "");

  if (!subject) add("warning", "subject_missing", "Subject line is empty.");
  if (subject.length > 70) add("warning", "subject_long", "Subject is longer than 70 characters and may get clipped.");
  const letters = subject.replace(/[^a-z]/gi, "");
  if (letters.length >= 5 && letters === letters.toUpperCase()) {
    add("warning", "subject_caps", "Subject is mostly capital letters, which looks promotional.");
  }
  if ((subject.match(/!/g) || []).length >= 3) add("warning", "subject_punctuation", "Subject has several exclamation marks.");
  if (!preheader) add("info", "preheader_missing", "Add a preheader so inbox previews show useful context.");
  if (preheader.length > 140) add("info", "preheader_long", "Preheader is longer than 140 characters.");
  if (!text) add("warning", "text_missing", "Plain text is empty; a fallback will be generated from HTML.");
  if (!html) add("warning", "html_missing", "HTML body is empty; a fallback will be generated from plain text.");
  if (html.length > 102400) add("warning", "html_large", "HTML is over 102 KB and may be clipped by Gmail.");
  const links = html.match(/href\s*=\s*["']https?:\/\/[^"']+["']/gi) || [];
  if (links.length > 15) add("warning", "many_links", "HTML has more than 15 links.");
  if (/https?:\/\/(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl)\//i.test(html)) {
    add("warning", "url_shortener", "Avoid URL shorteners; link directly to your own domain.");
  }
  const combined = (subject + " " + htmlToText(html)).toLowerCase();
  const found = SPAM_TERMS.filter((term) => combined.includes(term));
  if (found.length > 0) {
    add("info", "spam_trigger_terms", "Some promotional phrases were found (" + found.join(", ") + ").");
  }
  if (/\{\{\s*[a-z0-9_]+\s*\}\}/i.test(html + " " + text)) {
    add("info", "unresolved_placeholder", "Templates are not merged yet; placeholders will be sent literally.");
  }
  if (/<img\b/i.test(html) && htmlToText(html).length < 20) {
    add("warning", "image_only", "Email is almost all image with little text; add a text summary.");
  }
  return warnings;
}

export function computeWarmup(
  settings: Pick<
    EmailConfig,
    | "warmupEnabled"
    | "warmupStartAt"
    | "warmupStartLimit"
    | "warmupIncrement"
    | "dailyLimit"
    | "minuteLimit"
  >,
  sentToday: number,
  now: Date = new Date()
): EmailWarmupState {
  const today = now.toISOString().slice(0, 10);
  const startRaw = /^\d{4}-\d{2}-\d{2}/.test(settings.warmupStartAt || "") ? settings.warmupStartAt.slice(0, 10) : today;
  const startMs = Date.parse(startRaw + "T00:00:00Z");
  const todayMs = Date.parse(today + "T00:00:00Z");
  const day = Number.isFinite(startMs) ? Math.max(1, Math.floor((todayMs - startMs) / 86400000) + 1) : 1;
  const startLimit = Math.max(1, Math.min(settings.dailyLimit, settings.warmupStartLimit || 20));
  const increment = Math.max(1, settings.warmupIncrement || 20);
  const dailyLimit = Math.max(1, settings.dailyLimit || 500);
  const warmed = startLimit + Math.max(0, day - 1) * increment;
  const todayLimit = settings.warmupEnabled ? Math.min(dailyLimit, warmed) : dailyLimit;
  const sent = Math.max(0, sentToday);
  return {
    enabled: settings.warmupEnabled,
    day,
    startAt: startRaw,
    todayLimit,
    sentToday: sent,
    remainingToday: Math.max(0, todayLimit - sent),
    minuteLimit: Math.max(1, settings.minuteLimit || 20),
    dailyLimit,
    startLimit,
    increment,
  };
}

export interface SendErrorClass {
  kind: "config" | "recipient" | "retry";
  code: string;
  message: string;
  suppress: boolean;
}

export function classifySendError(error: unknown): SendErrorClass {
  const object = (error || {}) as { code?: unknown; message?: unknown };
  const code = typeof object.code === "string" && object.code ? object.code : "E_UNKNOWN";
  const message = error instanceof Error ? error.message : String(object.message || error || "Email send failed");
  const retry = new Set([
    "E_RATE_LIMIT_EXCEEDED",
    "E_DAILY_LIMIT_EXCEEDED",
    "E_INTERNAL_SERVER_ERROR",
    "E_EMAIL_SENDING_NOT_READY",
  ]);
  const config = new Set([
    "E_SENDER_DOMAIN_NOT_AVAILABLE",
    "E_SENDER_DOMAIN_NOT_CONFIGURED",
    "E_SENDER_NOT_VERIFIED",
    "E_ACCOUNT_SUSPENDED",
    "E_FIELD_MISSING",
    "E_BINDING_MISSING",
  ]);
  if (retry.has(code)) return { kind: "retry", code, message, suppress: false };
  if (config.has(code)) return { kind: "config", code, message, suppress: false };
  const suppress = code === "E_RECIPIENT_SUPPRESSED" || code === "E_DELIVERY_FAILED";
  return { kind: "recipient", code, message, suppress };
}

export function normalizeWebhookEvent(raw: unknown): NormalizedEmailEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const email = normalizeEmail(
    typeof value.email === "string"
      ? value.email
      : typeof value.recipient === "string"
        ? value.recipient
        : typeof value.to === "string"
          ? value.to
          : ""
  );
  if (!isValidEmail(email)) return null;
  const rawType = String(value.type || value.event || value.eventType || "").trim().toLowerCase();
  const map: Record<string, NormalizedEmailEvent["type"]> = {
    bounce: "BOUNCE",
    hard_bounce: "BOUNCE",
    "hard-bounce": "BOUNCE",
    permanent_bounce: "BOUNCE",
    complaint: "COMPLAINT",
    spam: "COMPLAINT",
    abuse: "COMPLAINT",
    unsubscribe: "UNSUBSCRIBE",
    unsub: "UNSUBSCRIBE",
    delivered: "DELIVERED",
    delivery: "DELIVERED",
  };
  const type = map[rawType];
  if (!type) return null;
  return {
    email,
    type,
    campaignId: typeof value.campaignId === "string" ? value.campaignId : typeof value.campaign_id === "string" ? value.campaign_id : null,
    recipientId: typeof value.recipientId === "string" ? value.recipientId : typeof value.recipient_id === "string" ? value.recipient_id : null,
    messageId: typeof value.messageId === "string" ? value.messageId : typeof value.message_id === "string" ? value.message_id : null,
    reason: typeof value.reason === "string" ? value.reason.trim().slice(0, 300) || null : null,
  };
}

export function normalizeTxtData(data: string): string {
  const trimmed = data.trim();
  if (!trimmed.startsWith('"')) return trimmed.replace(/\\"/g, '"');
  const parts = trimmed.match(/"(?:[^"\\]|\\.)*"/g) || [trimmed];
  return parts
    .map((part) => part.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, "\\"))
    .join("");
}

export function extractTxtRecords(answers: Array<{ data?: string; type?: number }> | undefined): string[] {
  return (answers || [])
    .filter((answer) => typeof answer?.data === "string" && (answer.type === undefined || answer.type === 16))
    .map((answer) => normalizeTxtData(answer.data as string))
    .filter(Boolean);
}

function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function normalizeEmailSettingsInput(
  input: EmailSettingsInput,
  current: EmailConfig,
  now: Date = new Date()
): EmailConfig {
  const next: EmailConfig = { ...current };
  if (input.fromName !== undefined) next.fromName = input.fromName.trim().slice(0, 120);
  if (input.footerAddress !== undefined) next.footerAddress = input.footerAddress.trim().slice(0, 240);
  if (input.fromEmail !== undefined) {
    const email = normalizeEmail(input.fromEmail);
    if (email && !isValidEmail(email)) throw new Error("From email is not valid.");
    next.fromEmail = email;
  }
  if (input.replyTo !== undefined) {
    const email = normalizeEmail(input.replyTo);
    if (email && !isValidEmail(email)) throw new Error("Reply-to email is not valid.");
    next.replyTo = email;
  }
  if (input.domain !== undefined) {
    const raw = input.domain.trim();
    const domain = normalizeDomain(raw);
    if (raw && !domain) throw new Error("Sending domain must be a hostname like example.com (no protocol or path).");
    next.domain = domain;
  }
  if (input.dkimSelector !== undefined) {
    const selector = input.dkimSelector.trim().toLowerCase() || "cf-bounce";
    if (!/^[a-z0-9._-]{1,60}$/.test(selector)) throw new Error("DKIM selector can only contain letters, digits, dots, dashes and underscores.");
    next.dkimSelector = selector;
  }
  if (input.minuteLimit !== undefined) {
    const limit = Number(input.minuteLimit);
    if (Number.isFinite(limit)) next.minuteLimit = Math.max(1, Math.min(300, Math.round(limit)));
  }
  if (input.dailyLimit !== undefined) {
    const limit = Number(input.dailyLimit);
    if (Number.isFinite(limit)) next.dailyLimit = Math.max(1, Math.min(100000, Math.round(limit)));
  }
  if (input.warmupEnabled !== undefined) next.warmupEnabled = Boolean(input.warmupEnabled);
  if (input.warmupStartAt !== undefined) {
    const raw = input.warmupStartAt.trim();
    if (!raw) next.warmupStartAt = todayIso(now);
    else if (/^\d{4}-\d{2}-\d{2}/.test(raw) && Number.isFinite(Date.parse(raw.slice(0, 10) + "T00:00:00Z"))) {
      next.warmupStartAt = raw.slice(0, 10);
    } else {
      throw new Error("Warmup start date must be in YYYY-MM-DD format.");
    }
  }
  if (!next.warmupStartAt) next.warmupStartAt = todayIso(now);
  if (input.warmupStartLimit !== undefined) {
    const limit = Number(input.warmupStartLimit);
    if (Number.isFinite(limit)) next.warmupStartLimit = Math.max(1, Math.min(next.dailyLimit, Math.round(limit)));
  }
  if (input.warmupIncrement !== undefined) {
    const increment = Number(input.warmupIncrement);
    if (Number.isFinite(increment)) next.warmupIncrement = Math.max(1, Math.min(10000, Math.round(increment)));
  }
  next.warmupStartLimit = Math.max(1, Math.min(next.dailyLimit, next.warmupStartLimit));
  return next;
}
