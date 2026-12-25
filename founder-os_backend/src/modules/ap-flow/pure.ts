// ap-flow/pure.ts — ap_flow webhook parsing + decision prompt (sync-only).
//
// ap_flow outbound webhook envelope (API.md §5):
//   { id: "evt_...", type: "lead.created", created_at, data: { lead: {...} } }
// Signature: X-Apflow-Signature: sha256=HMAC-SHA256(secret, timestamp + "." + rawBody)
export const APFLOW_DECISION_MODEL = "typesafe/jev-1.16";

export interface ApflowLead {
  id: string;
  eventId: string;
  eventType: string;
  title: string;
  description: string;
  sourceName: string;
  sourceRaw: string;
  channel: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  company: string;
  occurredAt: string;
  rawText: string;
}

export interface ApflowDecision {
  isLead: boolean;
  confidence: number;
  reason: string;
}

function str(v: unknown, max = 500): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function longText(v: unknown, max = 4000): string {
  return String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
}

function headersLower(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers ?? {})) out[k.toLowerCase()] = String(v ?? "");
  return out;
}

function hex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

function equalString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Verify ap_flow's timestamp + "." + rawBody HMAC-SHA256 signature. */
export async function verifyApflowSignature(
  rawBody: string,
  headers: Record<string, string> | undefined,
  secret: string,
): Promise<boolean> {
  const h = headersLower(headers);
  const signature = h["x-apflow-signature"] || "";
  const timestamp = h["x-apflow-timestamp"] || "";
  if (!secret || !signature || !timestamp) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`${timestamp}.${rawBody}`),
    );
    const expected = "sha256=" + hex(new Uint8Array(sig));
    return equalString(signature.trim(), expected);
  } catch {
    return false;
  }
}

/** Stable staging/dedupe key: the ap_flow lead id, else the event id. */
export function apflowExternalId(payload: any): string {
  const lead = payload?.data?.lead ?? payload?.lead ?? null;
  return str(lead?.id, 160) || str(payload?.id, 160);
}

function buildRawText(lead: Record<string, any>, sourceName: string, channel: string): string {
  const lines: string[] = [];
  const title = longText(lead?.title, 300);
  const description = longText(lead?.description, 3000);
  if (title) lines.push(title);
  if (description && description !== title) lines.push(description);
  const contact: string[] = [];
  if (lead?.contact_name) contact.push(`Contact: ${str(lead.contact_name, 160)}`);
  if (lead?.contact_company) contact.push(`Company: ${str(lead.contact_company, 200)}`);
  if (lead?.contact_phone) contact.push(`Phone: ${str(lead.contact_phone, 60)}`);
  if (lead?.contact_email) contact.push(`Email: ${str(lead.contact_email, 200)}`);
  if (contact.length) lines.push(contact.join(" · "));
  if (!lines.length) lines.push(`Lead from ${sourceName}${channel ? ` (${channel})` : ""}`);
  return lines.join("\n").slice(0, 2000);
}

export function parseApflowEvent(payload: any): {
  eventType: string;
  eventId: string;
  lead: ApflowLead | null;
} {
  const eventType = str(payload?.type, 80);
  const eventId = str(payload?.id, 160);
  const rawLead = payload?.data?.lead ?? payload?.lead ?? null;
  if (!rawLead || typeof rawLead !== "object") return { eventType, eventId, lead: null };
  const sourceName = str(rawLead?.source_name, 60) || str(rawLead?.channel, 60) || "Digital";
  const channel = str(rawLead?.channel, 60);
  const sourceRaw = sourceName + (channel && channel.toLowerCase() !== sourceName.toLowerCase() ? ` · ${channel}` : "");
  const lead: ApflowLead = {
    id: str(rawLead?.id, 160) || eventId,
    eventId,
    eventType,
    title: longText(rawLead?.title, 300),
    description: longText(rawLead?.description, 3000),
    sourceName,
    sourceRaw: sourceRaw.slice(0, 200),
    channel,
    contactName: str(rawLead?.contact_name, 120),
    contactPhone: str(rawLead?.contact_phone, 40),
    contactEmail: str(rawLead?.contact_email, 160),
    company: str(rawLead?.contact_company, 200),
    occurredAt: str(rawLead?.created_at, 40),
    rawText: buildRawText(rawLead, sourceName, channel),
  };
  return { eventType, eventId, lead };
}

export function buildDecisionMessages(lead: ApflowLead): Array<{ role: "system" | "user"; content: string }> {
  const system = [
    "You are a lead-qualification gate for a B2B industrial sales CRM.",
    "Decide whether an incoming lead from the company's omnichannel inbox is a genuine potential sales lead.",
    "A genuine lead expresses commercial interest: product/service requirement, pricing, quotation, purchase, or an enquiry about what the company sells.",
    "NOT a lead: greeting-only messages, spam, wrong number, personal chat, internal/test messages, job or vendor solicitations, or anything with no commercial intent.",
    'Return STRICT JSON only, no markdown: {"isLead": boolean, "confidence": number between 0 and 1, "reason": "short reason"}',
  ].join(" ");
  const user = [
    `Source: ${lead.sourceName}${lead.channel ? ` (${lead.channel})` : ""}`,
    lead.contactName || lead.company ? `Contact: ${[lead.contactName, lead.company].filter(Boolean).join(" · ")}` : "",
    lead.contactPhone ? `Phone: ${lead.contactPhone}` : "",
    lead.contactEmail ? `Email: ${lead.contactEmail}` : "",
    "",
    "Lead content:",
    lead.rawText.slice(0, 4000),
  ].filter((l) => l !== "").join("\n");
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function parseApflowDecision(raw: any): ApflowDecision {
  if (!raw || typeof raw !== "object") throw new Error("decision model returned no JSON object");
  const rawBool = raw.isLead ?? raw.is_lead ?? raw.lead ?? raw.qualified;
  let isLead: boolean;
  if (typeof rawBool === "boolean") isLead = rawBool;
  else if (typeof rawBool === "string") {
    const v = rawBool.trim().toLowerCase();
    if (["true", "yes", "1"].includes(v)) isLead = true;
    else if (["false", "no", "0"].includes(v)) isLead = false;
    else throw new Error("decision model returned no isLead verdict");
  } else if (typeof rawBool === "number") isLead = rawBool !== 0;
  else throw new Error("decision model returned no isLead verdict");
  const confNum = Number(raw.confidence);
  const confidence = Number.isFinite(confNum) ? Math.max(0, Math.min(1, confNum)) : 0.5;
  const reason = str(raw.reason ?? raw.why ?? "", 500);
  return { isLead, confidence, reason };
}

export function buildCaptureInput(lead: ApflowLead, salesHeadId: string) {
  return {
    sourceName: lead.sourceName,
    sourceRaw: lead.sourceRaw,
    rawText: lead.rawText,
    clientCompany: lead.company,
    contactName: lead.contactName,
    contactPhone: lead.contactPhone,
    contactEmail: lead.contactEmail,
    productText: lead.title || lead.rawText.slice(0, 500),
    assignedAgentId: salesHeadId || "",
  };
}
