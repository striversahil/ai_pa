import { NextResponse } from "next/server";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { q } from "./db";
import { getMetaSettings } from "./settings";
import { applyWebhookStatus } from "./campaigns";
import { applyTemplateWebhook } from "./templates";
import { normalizePhone } from "./phone";
import { applyMessageStatus, ensureConversationForPhone, recordInboundMessage } from "./inbox";
import { describeInboundMessage } from "./inbox-utils";
import { handleLeadGenWebhook, handleWhatsAppReferral } from "./meta-leads";

export interface MetaWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: Record<string, unknown>;
    }>;
  }>;
}

export async function handleMetaWebhookGet(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge") || "";
  const config = await getMetaSettings();
  if (mode === "subscribe" && token && token === config.verifyToken) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function verifyMetaSignature(raw: string, signature: string): Promise<boolean> {
  const config = await getMetaSettings();
  if (!config.appSecret) return true;
  const expected = "sha256=" + createHmac("sha256", config.appSecret).update(raw).digest("hex");
  const a = Buffer.from(signature || "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handleMessagesField(value: Record<string, unknown>): Promise<void> {
  const statuses = Array.isArray(value.statuses) ? value.statuses : [];
  for (const status of statuses as Array<Record<string, unknown>>) {
    const errors = Array.isArray(status.errors) ? status.errors : [];
    const first = (errors[0] || {}) as Record<string, unknown>;
    if (status.id && status.status) {
      const code = first.code ? String(first.code) : null;
      const error = first.title ? String(first.title) : first.message ? String(first.message) : null;
      try {
        await applyWebhookStatus(String(status.id), String(status.status), code, error);
        await applyMessageStatus(String(status.id), String(status.status), code, error);
      } catch {
        // A single malformed status must not make Meta retry the whole batch.
      }
    }
  }

  const contacts = Array.isArray(value.contacts) ? value.contacts : [];
  const contactNames = new Map<string, string>();
  for (const contact of contacts as Array<Record<string, unknown>>) {
    const waId = contact.wa_id ? String(contact.wa_id) : "";
    const profile = (contact.profile || {}) as Record<string, unknown>;
    if (waId && typeof profile.name === "string" && profile.name.trim()) {
      contactNames.set(waId, profile.name.trim());
    }
  }
  const messages = Array.isArray(value.messages) ? value.messages : [];
  for (const message of messages as Array<Record<string, unknown>>) {
    const phone = message.from ? normalizePhone(String(message.from)) : null;
    if (!phone) continue;
    const profileName = contactNames.get(String(message.from)) || null;
    const content = describeInboundMessage(message);
    const timestamp = Number(message.timestamp) * 1000;
    const occurredAt = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp) : new Date();
    let conversationId: string | null = null;
    try {
      const base = await ensureConversationForPhone(phone, profileName, { createLead: false });
      conversationId = base.id;
    } catch (error) {
      console.error("Could not prepare WhatsApp conversation", {
        phone,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    const referral = message.referral;
    if (referral && typeof referral === "object") {
      try {
        await handleWhatsAppReferral({
          conversationId,
          phone,
          wamid: String(message.id || "wamid.referral." + randomUUID()),
          referral,
          occurredAt,
        });
      } catch (error) {
        console.error("Could not record WhatsApp ad referral", {
          wamid: String(message.id || ""),
          phone,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    try {
      await recordInboundMessage({
        phone,
        profileName,
        wamid: String(message.id || "wamid.inbound." + randomUUID()),
        type: content.type,
        body: content.body,
        mediaId: content.mediaId,
        mediaMime: content.mediaMime,
        timestamp: occurredAt,
        raw: message,
      });
    } catch (error) {
      console.error("Could not record inbound WhatsApp message", {
        wamid: String(message.id || ""),
        phone,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    const text = content.type === "TEXT" ? content.body : "";
    if (/^(stop|unsubscribe|opt.?out)$/i.test(text.trim())) {
      await q(
        "INSERT INTO suppressions (id, phone, reason, source) VALUES ($1,$2,'Customer replied STOP','webhook') ON CONFLICT (phone) DO NOTHING",
        [randomUUID(), phone]
      );
    }
  }
}

export async function processMetaPayload(
  payload: MetaWebhookPayload,
  options: { fields?: string[] } = {}
): Promise<void> {
  const allowed = options.fields ? new Set(options.fields) : null;
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const field = String(change.field || "unknown");
      const value = change.value || {};
      if (allowed && !allowed.has(field)) continue;
      await q("INSERT INTO webhook_events (id, field, payload) VALUES ($1,$2,$3::jsonb)", [
        randomUUID(),
        field,
        JSON.stringify({ field, value }),
      ]);
      if (field === "leadgen") {
        try {
          await handleLeadGenWebhook(value);
        } catch (error) {
          console.error("Could not ingest Meta leadgen webhook", {
            leadgenId: String(value.leadgen_id || ""),
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      if (field === "messages") {
        await handleMessagesField(value);
      }
      if (field === "message_template_status_update") {
        const templateId = String(value.message_template_id || "");
        const event = String(value.event || "").toUpperCase();
        const reason = value.reason ? String(value.reason) : null;
        if (templateId && event) await applyTemplateWebhook(templateId, event, reason);
      }
    }
  }
}

export async function handleMetaWebhookPost(
  request: Request,
  options: { fields?: string[] } = {}
): Promise<NextResponse> {
  const raw = await request.text();
  const signature = request.headers.get("x-hub-signature-256") || "";
  if (!(await verifyMetaSignature(raw, signature))) {
    return new NextResponse("Invalid signature", { status: 401 });
  }
  let payload: MetaWebhookPayload;
  try {
    payload = JSON.parse(raw) as MetaWebhookPayload;
  } catch {
    return new NextResponse("Bad payload", { status: 400 });
  }
  await processMetaPayload(payload, options);
  return new NextResponse("EVENT_RECEIVED", { status: 200 });
}
