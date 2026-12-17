import type {
  CustomLeadPreview,
  LeadSourceMapping,
  NormalizedCustomPushItem,
} from "./lead-source-types";

export const CUSTOM_SOURCE_PRESETS: Array<{
  id: string;
  label: string;
  description: string;
  mapping: LeadSourceMapping;
}> = [
  { id: "custom", label: "Custom form", description: "Auto-detect common field names.", mapping: {} },
  {
    id: "contact-form-7",
    label: "WordPress · Contact Form 7",
    description: "Maps your-name, your-email, your-phone, your-subject and your-message.",
    mapping: {
      name: "your-name",
      email: "your-email",
      phone: "your-phone",
      title: "your-subject",
      message: "your-message",
    },
  },
  {
    id: "elementor",
    label: "WordPress · Elementor Forms",
    description: "Reads the form_fields object Elementor posts.",
    mapping: {
      name: "form_fields.name",
      email: "form_fields.email",
      phone: "form_fields.phone",
      message: "form_fields.message",
    },
  },
  {
    id: "webflow",
    label: "Webflow / HTML form",
    description: "Maps name, email, phone and message fields.",
    mapping: { name: "name", email: "email", phone: "phone", message: "message" },
  },
  {
    id: "zapier",
    label: "Zapier / Make / n8n",
    description: "Auto-detect the payload your automation forwards.",
    mapping: {},
  },
];

const MAPPING_FIELDS: Array<keyof LeadSourceMapping> = [
  "externalId",
  "name",
  "phone",
  "email",
  "company",
  "message",
  "title",
  "occurredAt",
];

export const MAPPING_LABELS: Record<keyof LeadSourceMapping, string> = {
  externalId: "Submission id",
  name: "Full name",
  phone: "Phone",
  email: "Email",
  company: "Company",
  message: "Message",
  title: "Title / subject",
  occurredAt: "Submitted at",
};

const AUTO_KEYS: Record<keyof LeadSourceMapping, string[]> = {
  externalId: ["externalId", "external_id", "id", "lead_id", "leadId", "submissionId", "submission_id", "reference", "ref", "entryId", "entry_id"],
  name: ["name", "fullName", "full_name", "contactName", "contact_name", "customerName", "customer_name", "senderName", "sender_name", "your-name", "your_name"],
  phone: ["phone", "mobile", "phoneNumber", "phone_number", "contactPhone", "contact_phone", "senderMobile", "sender_mobile", "your-phone", "your_phone", "tel", "whatsapp", "whatsappNumber"],
  email: ["email", "emailAddress", "email_address", "senderEmail", "sender_email", "your-email", "your_email"],
  company: ["company", "companyName", "company_name", "senderCompany", "sender_company", "organisation", "organization", "your-company", "your_company"],
  message: ["message", "comments", "comment", "description", "details", "your-message", "your_message", "enquiry", "inquiry", "requirement", "notes"],
  title: ["title", "subject", "your-subject", "your_subject", "product", "interest", "requirement_type"],
  occurredAt: ["occurredAt", "occurred_at", "date", "time", "createdAt", "created_at", "timestamp", "submittedAt", "submitted_at"],
};

const WRAPPER_KEYS = ["data", "lead", "fields", "payload", "submission", "form", "formData", "form_data", "body", "result"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function readPath(source: unknown, path: string): unknown {
  if (!path) return undefined;
  let current: unknown = source;
  for (const part of path.split(".")) {
    if (!isRecord(current)) return undefined;
    current = current[part];
  }
  return current;
}

export function stringValue(value: unknown, max = 2000): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value.trim().slice(0, max);
  if (typeof value === "number" || typeof value === "boolean") return String(value).slice(0, max);
  if (Array.isArray(value)) {
    const strings = value.map((item) => (typeof item === "string" ? item : "")).filter(Boolean);
    return strings.join(", ").slice(0, max);
  }
  return "";
}

function deepAutoValue(value: unknown, keys: string[], depth: number): string {
  if (!isRecord(value)) return "";
  for (const key of keys) {
    const candidate = value[key];
    if (candidate !== undefined && candidate !== null) {
      const text = stringValue(candidate);
      if (text) return text;
    }
  }
  if (depth <= 0) return "";
  for (const nested of Object.values(value)) {
    if (!isRecord(nested)) continue;
    const found = deepAutoValue(nested, keys, depth - 1);
    if (found) return found;
  }
  return "";
}

function autoValue(raw: Record<string, unknown>, field: keyof LeadSourceMapping): string {
  return deepAutoValue(raw, AUTO_KEYS[field], 2);
}

function fieldValue(raw: Record<string, unknown>, mapping: LeadSourceMapping, field: keyof LeadSourceMapping): string {
  const path = mapping[field];
  if (path && path.trim()) {
    const mapped = readPath(raw, path.trim());
    const value = stringValue(mapped);
    if (value) return value;
  }
  return autoValue(raw, field);
}

/** Shallow check used only to decide whether a payload needs unwrapping. */
export function looksLikeLead(raw: Record<string, unknown>): boolean {
  if (Object.keys(raw).length === 0) return false;
  return MAPPING_FIELDS.some((field) =>
    AUTO_KEYS[field].some((key) => {
      const value = raw[key];
      return value !== undefined && value !== null && stringValue(value).length > 0;
    })
  );
}

/** Unwraps the common wrapper shapes form builders and automations post. */
export function unwrapPayload(raw: unknown): Record<string, unknown> | null {
  if (isRecord(raw)) {
    if (looksLikeLead(raw)) return raw;
    for (const key of WRAPPER_KEYS) {
      const value = raw[key];
      if (isRecord(value)) {
        const nested = unwrapPayload(value);
        if (nested) return nested;
      }
    }
    return raw;
  }
  return null;
}

export function normalizeCustomItems(payload: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.map((item) => unwrapPayload(item)).filter((item): item is Record<string, unknown> => Boolean(item));
  }
  const all = payload as Record<string, unknown> | null;
  if (isRecord(all)) {
    for (const key of ["leads", "items", "records", "submissions", "entries"]) {
      const value = all[key];
      if (Array.isArray(value)) {
        return value.map((item) => unwrapPayload(item)).filter((item): item is Record<string, unknown> => Boolean(item));
      }
    }
  }
  const single = unwrapPayload(payload);
  return single ? [single] : [];
}

function combineName(raw: Record<string, unknown>, mapped: string): string {
  if (mapped) return mapped;
  const first = stringValue(raw.first_name ?? raw.firstName ?? raw["first-name"]);
  const last = stringValue(raw.last_name ?? raw.lastName ?? raw["last-name"]);
  return [first, last].filter(Boolean).join(" ").trim();
}

export function parseCustomLead(raw: Record<string, unknown>, mapping: LeadSourceMapping): NormalizedCustomPushItem {
  const get = (field: keyof LeadSourceMapping) => fieldValue(raw, mapping, field);
  const name = combineName(raw, get("name"));
  const phone = get("phone");
  const email = get("email").toLowerCase();
  const company = get("company");
  const message = get("message");
  const title = get("title");
  const externalId = get("externalId") || null;
  const occurredRaw = get("occurredAt");
  const occurredAt = occurredRaw && Number.isFinite(Date.parse(occurredRaw)) ? new Date(occurredRaw).toISOString() : null;
  return {
    externalId,
    title: (title || message || "Website form submission").slice(0, 160),
    description: message,
    contact: {
      name: name || null,
      phone: phone || null,
      email: email || null,
      company: company || null,
    },
    occurredAt,
    payload: { fields: raw },
  };
}

export function previewCustomPayload(raw: unknown, mapping: LeadSourceMapping): CustomLeadPreview {
  const item = Array.isArray(raw) ? unwrapPayload(raw[0]) : unwrapPayload(raw);
  if (!item) {
    return {
      ok: false,
      contact: { name: "", phone: "", email: "", company: "" },
      title: "",
      description: "",
      externalId: null,
      occurredAt: null,
      warnings: ["Payload must be a JSON object or an array of objects."],
    };
  }
  const parsed = parseCustomLead(item, mapping);
  const warnings: string[] = [];
  if (!parsed.contact.phone && !parsed.contact.email) warnings.push("No phone or email detected — the lead would be filed with no way to reach the contact.");
  if (!parsed.externalId) warnings.push("No submission id detected — duplicate protection falls back to the contact and payload fingerprint.");
  if (!parsed.contact.name) warnings.push("No name detected — the title or contact identifier will be used as the lead name.");
  return {
    ok: true,
    contact: {
      name: parsed.contact.name || "",
      phone: parsed.contact.phone || "",
      email: parsed.contact.email || "",
      company: parsed.contact.company || "",
    },
    title: parsed.title,
    description: parsed.description,
    externalId: parsed.externalId,
    occurredAt: parsed.occurredAt,
    warnings,
  };
}

export function normalizeLeadSourceMapping(input: unknown): LeadSourceMapping {
  const out: LeadSourceMapping = {};
  if (!isRecord(input)) return out;
  for (const field of MAPPING_FIELDS) {
    const value = stringValue(input[field], 160);
    if (value) out[field] = value;
  }
  return out;
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null) ?? "null";
  if (Array.isArray(value)) return "[" + value.map((item) => stableStringify(item)).join(",") + "]";
  const record = value as Record<string, unknown>;
  return (
    "{" +
    Object.keys(record)
      .sort()
      .map((key) => JSON.stringify(key) + ":" + stableStringify(record[key]))
      .join(",") +
    "}"
  );
}
