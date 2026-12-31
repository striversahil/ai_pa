// ap-flow/pure.ts — ap_flow webhook parsing + decision-model questions (sync-only).
//
// ap_flow outbound webhook envelope (API.md §5):
//   { id: "evt_...", type: "lead.created", created_at, data: { lead: {...} } }
// Signature: X-Apflow-Signature: sha256=HMAC-SHA256(secret, timestamp + "." + rawBody)
//
// Decision model: OpenRouter Decisions API (`POST /api/v1/decisions`) with
// `typesafe/jev-1.16` — a decisions model, not a chat-completions model.
export const APFLOW_DECISION_MODEL = "typesafe/jev-1.16";
export const APFLOW_LEAD_THRESHOLD = 0.5;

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

export interface ApflowAttribution {
  kind: "whatsapp" | "meta" | "email";
  channelLabel: string;
  campaignId: string;
  campaignName: string;
  adId: string;
  adName: string;
  templateId: string;
  templateName: string;
  subject: string;
  sentAt: string;
  matchedBy: string;
  messageId: string;
  wamid: string;
  conversationId: string;
  details: Record<string, unknown>;
}

/** Explicit attribution emitted by ap_flow on lead.created / message.inbound. */
export function parseApflowAttribution(payload: any): ApflowAttribution | null {
  const candidates = [
    payload?.attribution,
    payload?.data?.attribution,
    payload?.data?.lead?.attribution,
    payload?.data?.conversation?.attribution,
    payload?.lead?.attribution,
    payload?.conversation?.attribution,
  ];
  const raw = candidates.find((v) => v && typeof v === "object" && !Array.isArray(v));
  if (!raw) return null;
  const kind = str(raw.kind, 20).toLowerCase();
  if (kind !== "whatsapp" && kind !== "meta" && kind !== "email") return null;
  const details = raw.details && typeof raw.details === "object" && !Array.isArray(raw.details)
    ? (raw.details as Record<string, unknown>)
    : (raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload) ? (raw.payload as Record<string, unknown>) : {});
  return {
    kind,
    channelLabel: str(raw.channelLabel ?? raw.channel_label, 60) || (kind === "whatsapp" ? "WhatsApp" : kind === "meta" ? "Meta Ads" : "Email"),
    campaignId: str(raw.campaignId ?? raw.campaign_id, 160),
    campaignName: str(raw.campaignName ?? raw.campaign_name, 240),
    adId: str(raw.adId ?? raw.ad_id, 160),
    adName: str(raw.adName ?? raw.ad_name, 240),
    templateId: str(raw.templateId ?? raw.template_id, 160),
    templateName: str(raw.templateName ?? raw.template_name, 240),
    subject: str(raw.subject, 300),
    sentAt: str(raw.sentAt ?? raw.sent_at, 60),
    matchedBy: str(raw.matchedBy ?? raw.matched_by, 80),
    messageId: str(raw.messageId ?? raw.message_id, 160),
    wamid: str(raw.wamid, 300),
    conversationId: str(raw.conversationId ?? raw.conversation_id, 160),
    details,
  };
}

export interface ApflowInboundMessage {
  eventId: string;
  eventType: string;
  leadId: string;
  conversationId: string;
  messageId: string;
  sourceName: string;
  sourceRaw: string;
  channel: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  company: string;
  body: string;
  occurredAt: string;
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

/** Stable staging/dedupe key: lead id for lead events, message id for inbound
 *  message events, else the event id. */
export function apflowExternalId(payload: any): string {
  const lead = payload?.data?.lead ?? payload?.lead ?? null;
  const message = payload?.data?.message ?? payload?.message ?? null;
  return str(lead?.id, 160) || str(message?.id, 160) || str(payload?.id, 160);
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

/** Parse ap_flow's `message.inbound` envelope. WhatsApp `lead.created` fires
 *  before the inbound message is stored and has no request text, so the
 *  message event is the classification trigger for WhatsApp leads. */
export function parseApflowInboundMessage(payload: any): ApflowInboundMessage | null {
  const eventType = str(payload?.type, 80);
  const eventId = str(payload?.id, 160);
  const data = payload?.data ?? payload ?? {};
  const msg = data?.message ?? payload?.message ?? null;
  const conv = data?.conversation ?? payload?.conversation ?? null;
  if (!msg || typeof msg !== "object") return null;
  const direction = str(msg?.direction, 20).toLowerCase();
  if (direction && direction !== "inbound") return null;
  const channel = str(conv?.channel ?? conv?.source_channel ?? "WHATSAPP", 60) || "WHATSAPP";
  const sourceName = str(conv?.source_name, 60) || (channel.toLowerCase() === "whatsapp" ? "WhatsApp" : channel);
  const sourceRaw = (sourceName + (channel && channel.toLowerCase() !== sourceName.toLowerCase() ? ` · ${channel}` : "")).slice(0, 200);
  const body = longText(msg?.body ?? msg?.text ?? msg?.caption ?? "", 3000);
  return {
    eventId,
    eventType,
    leadId: str(conv?.lead_id ?? conv?.leadId ?? msg?.lead_id, 160),
    conversationId: str(conv?.id ?? msg?.conversation_id, 160),
    messageId: str(msg?.id, 160),
    sourceName,
    sourceRaw,
    channel,
    contactName: str(conv?.name ?? conv?.profile_name ?? conv?.contact_name, 160),
    contactPhone: str(conv?.contact_phone ?? conv?.phone, 60),
    contactEmail: str(conv?.contact_email, 200),
    company: str(conv?.contact_company, 200),
    body,
    occurredAt: str(msg?.created_at ?? payload?.created_at, 40),
  };
}

/** Project an inbound message into the same shape the lead pipeline uses. */
export function inboundMessageAsLead(msg: ApflowInboundMessage): ApflowLead {
  const body = longText(msg.body, 3000);
  const firstLine = body.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return {
    id: msg.leadId || msg.conversationId || msg.messageId || msg.eventId,
    eventId: msg.eventId,
    eventType: msg.eventType || "message.inbound",
    title: firstLine.slice(0, 300),
    description: body,
    sourceName: msg.sourceName,
    sourceRaw: msg.sourceRaw,
    channel: msg.channel,
    contactName: msg.contactName,
    contactPhone: msg.contactPhone,
    contactEmail: msg.contactEmail,
    company: msg.company,
    occurredAt: msg.occurredAt,
    rawText: body.slice(0, 2000),
  };
}

/** WhatsApp auto-creates a lead before its first message exists: title is
 *  only the contact name and description is empty. Do not send that empty
 *  shell to the decision model; wait for `message.inbound`. */
export function shouldDeferApflowLead(lead: ApflowLead): boolean {
  if (!/whatsapp/i.test(`${lead.sourceName} ${lead.channel}`)) return false;
  if (lead.description.trim()) return false;
  const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const title = norm(lead.title);
  const contact = norm(lead.contactName);
  const company = norm(lead.company);
  const phone = norm(lead.contactPhone);
  return !title || title === contact || title === company || title === phone;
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

/** State text for the Decisions API: source, contact + the lead's own words. */
export function buildDecisionState(lead: ApflowLead): string {
  return [
    `Source: ${lead.sourceName}${lead.channel ? ` (${lead.channel})` : ""}`,
    lead.contactName || lead.company ? `Contact: ${[lead.contactName, lead.company].filter(Boolean).join(" · ")}` : "",
    lead.contactPhone ? `Phone: ${lead.contactPhone}` : "",
    lead.contactEmail ? `Email: ${lead.contactEmail}` : "",
    "",
    "Lead content:",
    lead.rawText.slice(0, 4000),
  ].filter((l) => l !== "").join("\n");
}

/** Typed Decisions questions accepted by `typesafe/jev-1.16`
 *  (noul/predicate/choice/score/box; extract_* is rejected). */
export function buildDecisionQuestions(): Record<string, unknown> {
  return {
    is_lead: {
      type: "noul",
      instructions: "Is this incoming inbox message a genuine potential sales lead for a B2B industrial products company?",
      criteria: {
        true: "Expresses commercial interest: product/service requirement, pricing, quotation, purchase, or an enquiry about what the company sells.",
        false: "Greeting only, spam, wrong number, personal chat, internal/test message, job or vendor solicitation, or no commercial intent.",
      },
    },
    category: {
      type: "choice",
      instructions: "Classify the incoming inbox message.",
      criteria: {
        lead: "Genuine potential sales lead with commercial intent.",
        not_lead: "Greeting only, spam, wrong number, personal chat, internal/test message, job or vendor solicitation, or no commercial intent.",
      },
    },
  };
}

/** Parse the Decisions API response (`answers.is_lead` noul probability). */
export function parseApflowDecision(raw: any): ApflowDecision {
  if (!raw || typeof raw !== "object") throw new Error("decision model returned no answers");
  const answers = raw.answers && typeof raw.answers === "object" ? raw.answers : raw;
  const leadAns = answers?.is_lead ?? answers?.isLead;
  if (!leadAns || typeof leadAns !== "object") throw new Error("decision model returned no is_lead answer");
  if (leadAns.type === "refusal") throw new Error("decision model refused the is_lead question");
  const prob = Number(leadAns.noul ?? leadAns.probability);
  if (!Number.isFinite(prob)) throw new Error("decision model returned no is_lead probability");
  const probability = Math.max(0, Math.min(1, prob));
  const cat = answers?.category ?? answers?.classification;
  const reason = cat && typeof cat === "object" && cat.type !== "refusal" && typeof cat.choice === "string"
    ? str(cat.choice, 500)
    : "";
  const confRaw = Number(leadAns.confidence ?? (cat && typeof cat === "object" ? cat.confidence : NaN));
  const confidence = Number.isFinite(confRaw) ? Math.max(0, Math.min(1, confRaw)) : probability;
  return { isLead: probability >= APFLOW_LEAD_THRESHOLD, confidence, reason };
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
