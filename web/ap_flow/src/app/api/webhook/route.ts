import { NextResponse } from "next/server";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { q } from "@/lib/db";
import { getMetaSettings } from "@/lib/settings";
import { applyWebhookStatus } from "@/lib/campaigns";
import { applyTemplateWebhook } from "@/lib/templates";
import { normalizePhone } from "@/lib/phone";
import { applyMessageStatus, recordInboundMessage } from "@/lib/inbox";
import { describeInboundMessage } from "@/lib/inbox-utils";
import { handleLeadGenWebhook, handleWhatsAppReferral } from "@/lib/meta-leads";

export async function GET(request: Request): Promise<NextResponse> {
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

export async function POST(request: Request): Promise<NextResponse> {
  const raw = await request.text();
  const config = await getMetaSettings();
  const signature = request.headers.get("x-hub-signature-256") || "";
  if (config.appSecret) {
    const expected = "sha256=" + createHmac("sha256", config.appSecret).update(raw).digest("hex");
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return new NextResponse("Invalid signature", { status: 401 });
    }
  }
  let payload: {
    entry?: Array<{
      changes?: Array<{
        field?: string;
        value?: Record<string, unknown>;
      }>;
    }>;
  };
  try {
    payload = JSON.parse(raw);
  } catch {
    return new NextResponse("Bad payload", { status: 400 });
  }
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const field = String(change.field || "unknown");
      const value = change.value || {};
      await q("INSERT INTO webhook_events (id, field, payload) VALUES ($1,$2,$3::jsonb)", [
        randomUUID(),
        field,
        JSON.stringify({ field, value }),
      ]);
      if (field === "leadgen") {
        try {
          await handleLeadGenWebhook(value);
        } catch (error) {
          // Return 200 so Meta does not replay the whole lead batch forever.
          console.error("Could not ingest Meta leadgen webhook", {
            leadgenId: String(value.leadgen_id || ""),
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      if (field === "messages") {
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
          let recordedConversationId: string | null = null;
          try {
            const recorded = await recordInboundMessage({
              phone,
              profileName,
              wamid: String(message.id || "wamid.inbound." + randomUUID()),
              type: content.type,
              body: content.body,
              mediaId: content.mediaId,
              mediaMime: content.mediaMime,
              timestamp: Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp) : new Date(),
              raw: message,
            });
            recordedConversationId = recorded?.conversation.id || null;
          } catch (error) {
            // Keep the webhook 200 so Meta does not replay the entire batch.
            console.error("Could not record inbound WhatsApp message", {
              wamid: String(message.id || ""),
              phone,
              error: error instanceof Error ? error.message : String(error),
            });
          }
          const referral = message.referral;
          if (referral && typeof referral === "object") {
            try {
              await handleWhatsAppReferral({
                conversationId: recordedConversationId,
                phone,
                wamid: String(message.id || "wamid.referral." + randomUUID()),
                referral,
                occurredAt: Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp) : new Date(),
              });
            } catch (error) {
              console.error("Could not record WhatsApp ad referral", {
                wamid: String(message.id || ""),
                phone,
                error: error instanceof Error ? error.message : String(error),
              });
            }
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
      if (field === "message_template_status_update") {
        const templateId = String(value.message_template_id || "");
        const event = String(value.event || "").toUpperCase();
        const reason = value.reason ? String(value.reason) : null;
        if (templateId && event) await applyTemplateWebhook(templateId, event, reason);
      }
    }
  }
  return new NextResponse("EVENT_RECEIVED", { status: 200 });
}
