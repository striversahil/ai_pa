import type { MarketplaceLead, MarketplaceProvider } from "./marketplace-types";

function str(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

export function pick(raw: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = str(raw[key]);
    if (value) return value;
  }
  return "";
}

function pickKey(raw: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== "") return raw[key];
  }
  return undefined;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Deterministic fallback id when a provider payload has no native identifier. */
export function stableLeadKey(payload: Record<string, unknown>): string {
  let hash = 2166136261;
  const text = JSON.stringify(payload);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return "fp-" + (hash >>> 0).toString(16);
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Parses ISO, IndiaMART (DD-MM-YYYY HH:mm:ss / DD-Mon-YYYY) and epoch values. */
export function parseLooseDate(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" || /^\d{10,13}$/.test(String(value).trim())) {
    const raw = Number(value);
    const ms = raw < 10_000_000_000 ? raw * 1000 : raw;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const text = String(value).trim();
  const named = text.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,})[-\s/](\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (named) {
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    const day = +named[1];
    if (month !== undefined && day >= 1 && day <= 31) {
      const date = new Date(Date.UTC(+named[3], month, day, +(named[4] || 0), +(named[5] || 0), +(named[6] || 0)));
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    }
  }
  const numeric = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[\s,]*(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (numeric) {
    const a = +numeric[1];
    const b = +numeric[2];
    // IndiaMART and Indian portals send day-first dates; swap only if day-first is impossible.
    const day = b > 12 && a <= 12 ? b : a;
    const month = (b > 12 && a <= 12 ? a : b) - 1;
    if (day >= 1 && day <= 31 && month >= 0 && month <= 11) {
      const date = new Date(Date.UTC(+numeric[3], month, day, +(numeric[4] || 0), +(numeric[5] || 0), +(numeric[6] || 0)));
      return Number.isNaN(date.getTime()) ? null : date.toISOString();
    }
  }
  const direct = new Date(text);
  if (!Number.isNaN(direct.getTime())) return direct.toISOString();
  return null;
}

function finish(
  raw: Record<string, unknown>,
  provider: string,
  fields: {
    externalId: string;
    title: string;
    description: string;
    name: string;
    phone: string;
    email: string;
    company: string;
    occurredAt: string | null;
  }
): MarketplaceLead {
  const externalId = fields.externalId || stableLeadKey(raw);
  const placeholderTitles = ["Marketplace enquiry", "JustDial enquiry", "TradeIndia enquiry", "Alibaba.com enquiry"];
  const hasTitle = Boolean(fields.title) && !placeholderTitles.includes(fields.title);
  if (!fields.phone && !fields.email && !fields.name && !fields.company && !hasTitle && !fields.description) {
    throw new Error("Lead payload has no contact or enquiry details.");
  }
  return {
    externalId,
    title: fields.title || null,
    description: fields.description || null,
    contact: {
      name: fields.name || null,
      phone: fields.phone || null,
      email: fields.email || null,
      company: fields.company || null,
    },
    occurredAt: fields.occurredAt,
    payload: { provider, ...raw },
  };
}

const QUERY_TYPE_LABELS: Record<string, string> = {
  W: "Direct enquiry",
  B: "Buy lead",
  P: "PNS call",
  BIZ: "Catalog view",
  WA: "WhatsApp enquiry",
  BL: "Buy lead",
};

export function indiaMartQueryLabel(type: string): string {
  return QUERY_TYPE_LABELS[type.toUpperCase()] || "Enquiry";
}

export function parseIndiaMartLead(raw: Record<string, unknown>): MarketplaceLead {
  const product = pick(raw, ["QUERY_PRODUCT_NAME", "query_product_name", "product"]);
  const subject = pick(raw, ["SUBJECT", "subject"]);
  const message = pick(raw, ["QUERY_MESSAGE", "query_message", "message"]);
  const queryType = pick(raw, ["QUERY_TYPE", "query_type"]);
  const mcat = pick(raw, ["QUERY_MCAT_NAME", "query_mcat_name"]);
  const city = pick(raw, ["SENDER_CITY", "sender_city"]);
  const state = pick(raw, ["SENDER_STATE", "sender_state"]);
  const title = product || subject || [indiaMartQueryLabel(queryType), mcat].filter(Boolean).join(" · ");
  const description = [subject && subject !== title ? subject : "", message].filter(Boolean).join("\n");
  const bare = raw.QUERY_TIME ? parseLooseDate(raw.QUERY_TIME) : null;
  return finish(raw, "indiamart", {
    externalId: pick(raw, ["UNIQUE_QUERY_ID", "unique_query_id"]),
    title,
    description: description || (city || state ? [city, state].filter(Boolean).join(", ") : mcat),
    name: pick(raw, ["SENDER_NAME", "sender_name"]),
    phone: pick(raw, [
      "SENDER_MOBILE",
      "SENDER_PHONE",
      "SENDER_MOBILE_ALT",
      "SENDER_PHONE_ALT",
      "sender_mobile",
      "sender_phone",
    ]),
    email: pick(raw, ["SENDER_EMAIL", "SENDER_EMAIL_ALT", "sender_email"]),
    company: pick(raw, ["SENDER_COMPANY", "sender_company"]),
    occurredAt: bare || parseLooseDate(raw.QUERY_TIME),
  });
}

export function parseTradeIndiaLead(raw: Record<string, unknown>): MarketplaceLead {
  const product = pick(raw, ["product_name", "PRODUCT_NAME", "product"]);
  const subject = pick(raw, ["subject", "SUBJECT", "inquiry_subject"]);
  const message = pick(raw, ["message", "MESSAGE", "query", "requirement"]);
  return finish(raw, "tradeindia", {
    externalId: pick(raw, ["rfi_id", "RFI_ID", "id", "inquiry_id"]),
    title: subject || product || "TradeIndia enquiry",
    description: [product && product !== subject ? product : "", message].filter(Boolean).join("\n"),
    name: pick(raw, ["sender_name", "SENDER_NAME", "name", "buyer_name"]),
    phone: pick(raw, ["sender_mobile", "SENDER_MOBILE", "mobile", "phone", "sender_phone"]),
    email: pick(raw, ["sender_email", "SENDER_EMAIL", "email"]),
    company: pick(raw, ["sender_co", "SENDER_CO", "company", "company_name"]),
    occurredAt: parseLooseDate(pickKey(raw, ["inquiry_date", "date", "created_on", "created_at", "time"])),
  });
}

export function parseAlibabaLead(raw: Record<string, unknown>): MarketplaceLead {
  const subject = pick(raw, ["subject", "inquirySubject", "productName", "product", "title"]);
  const message = pick(raw, ["message", "content", "inquiryContent", "requirement", "description"]);
  return finish(raw, "alibaba", {
    externalId: pick(raw, ["enquiryId", "inquiryId", "leadId", "requestId", "feedbackId", "id", "externalId"]),
    title: subject || "Alibaba.com enquiry",
    description: message,
    name: pick(raw, ["buyerName", "name", "senderName", "contactName", "customerName"]),
    phone: pick(raw, ["phone", "mobile", "telephone", "contactPhone", "buyerPhone", "senderMobile"]),
    email: pick(raw, ["email", "buyerEmail", "senderEmail", "contactEmail"]),
    company: pick(raw, ["company", "companyName", "buyerCompany", "senderCompany"]),
    occurredAt: parseLooseDate(pickKey(raw, ["createTime", "createdAt", "gmtCreate", "time", "date"])),
  });
}

export function parseJustDialLead(raw: Record<string, unknown>): MarketplaceLead {
  const query = pick(raw, ["query", "requirement", "category", "service", "product", "subject", "message"]);
  return finish(raw, "justdial", {
    externalId: pick(raw, ["lead_id", "leadId", "id", "enquiry_id", "request_id", "sr_no", "reference_id"]),
    title: query || "JustDial enquiry",
    description: pick(raw, ["message", "query", "requirement", "description"]),
    name: pick(raw, ["name", "customer_name", "caller_name", "sender_name", "user_name", "customerName"]),
    phone: pick(raw, ["mobile", "phone", "number", "contact_number", "mobile_number", "sender_mobile"]),
    email: pick(raw, ["email", "sender_email", "customer_email"]),
    company: pick(raw, ["company", "company_name", "sender_company"]),
    occurredAt: parseLooseDate(pickKey(raw, ["date", "time", "created_at", "timestamp", "lead_date", "createdAt"])),
  });
}

export function parseGenericLead(raw: Record<string, unknown>): MarketplaceLead {
  const message = pick(raw, ["description", "message", "requirement", "query", "content", "notes"]);
  const subject = pick(raw, ["title", "subject", "product", "productName", "service"]);
  return finish(raw, "generic", {
    externalId: pick(raw, ["externalId", "external_id", "id", "lead_id", "leadId", "reference", "ref"]),
    title: subject || "Marketplace enquiry",
    description: message,
    name: pick(raw, ["name", "contactName", "contact_name", "customerName", "customer_name", "senderName", "sender_name"]),
    phone: pick(raw, ["phone", "mobile", "phoneNumber", "phone_number", "contactPhone", "contact_phone", "senderMobile", "sender_mobile"]),
    email: pick(raw, ["email", "emailAddress", "email_address", "senderEmail", "sender_email"]),
    company: pick(raw, ["company", "companyName", "company_name", "senderCompany", "sender_company"]),
    occurredAt: parseLooseDate(pickKey(raw, ["occurredAt", "occurred_at", "date", "time", "createdAt", "created_at", "timestamp"])),
  });
}

export function parseMarketplaceLead(
  provider: MarketplaceProvider,
  raw: unknown
): MarketplaceLead {
  if (!isRecord(raw)) throw new Error("Lead payload must be a JSON object.");
  if (provider === "indiamart") return parseIndiaMartLead(raw);
  if (provider === "tradeindia") return parseTradeIndiaLead(raw);
  if (provider === "alibaba") return parseAlibabaLead(raw);
  if (provider === "justdial") return parseJustDialLead(raw);
  return parseGenericLead(raw);
}

/** Accepts single objects, arrays and the common list wrappers used by pull APIs. */
export function extractListingRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return [];
  const keys = ["RESPONSE", "response", "inquiries", "inquiry_list", "lead_list", "leads", "records", "data", "result", "rows"];
  for (const key of keys) {
    const value = payload[key];
    if (Array.isArray(value)) return value.filter(isRecord);
    if (isRecord(value)) {
      const nested = extractListingRows(value);
      if (nested.length > 0) return nested;
    }
  }
  if (
    payload.UNIQUE_QUERY_ID ||
    payload.rfi_id ||
    payload.RFI_ID ||
    payload.sender_mobile ||
    payload.SENDER_MOBILE ||
    payload.mobile ||
    payload.phone
  ) {
    return [payload];
  }
  return [];
}

/** Returns the provider's error message when a pull response reports failure. */
export function readPullError(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  const code = payload.CODE ?? payload.code;
  if (code !== undefined && code !== null) {
    const value = String(code);
    if (value === "204") return null;
    if (value !== "200" && value !== "0") {
      return pick(payload, ["MESSAGE", "message", "error", "ERROR"]) || "Provider returned code " + value;
    }
  }
  const status = String(payload.STATUS ?? payload.status ?? "").toUpperCase();
  if (["ERROR", "FAIL", "FAILED", "FALSE"].includes(status)) {
    const message = pick(payload, ["MESSAGE", "message", "error", "ERROR"]);
    if (/no leads|no data|no records/i.test(message)) return null;
    return message || "Provider reported a failed request.";
  }
  if (payload.success === false) {
    const message = pick(payload, ["message", "error", "MESSAGE"]);
    if (/no leads|no data|no records/i.test(message)) return null;
    return message || "Provider reported a failed request.";
  }
  return null;
}
