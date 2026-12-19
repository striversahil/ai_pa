import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getConversation, isSuppressed, recordOutboundMessage, setConversationMode } from "@/lib/inbox";
import { isWindowOpen } from "@/lib/inbox-utils";
import { bad, ok } from "@/lib/http";
import { MetaError, sendTemplateMessage, sendTextMessage } from "@/lib/meta";
import { getMetaSettings } from "@/lib/settings";
import { getTemplate } from "@/lib/templates";
import { buildSendComponents, extractVariables, previewBody } from "@/lib/template-payload";
import { scheduleFromInline } from "@/lib/scheduler/service";

function metaFailure(error: unknown): NextResponse {
  if (error instanceof MetaError) {
    if (error.code === 131047 || /24[- ]hour|re-?engagement/i.test(error.message)) {
      return bad(
        "The 24-hour customer service window is closed. Send an approved template to reopen the conversation.",
        409,
        { code: "WINDOW_CLOSED" }
      );
    }
    return bad(error.message, 502, { code: error.code, title: error.title });
  }
  return bad(error instanceof Error ? error.message : "Could not send the message.", 502);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const conversation = await getConversation(id);
  if (!conversation) return bad("Conversation not found.", 404);
  if (conversation.channel !== "WHATSAPP") {
    return bad(
      "This lead arrived from another channel. Replies are sent from that channel, not WhatsApp.",
      409,
      { code: "CHANNEL_READ_ONLY" }
    );
  }
  if (conversation.opted_out || (await isSuppressed(conversation.phone))) {
    return bad("This contact opted out. Remove the suppression before sending.", 409, {
      code: "OPTED_OUT",
    });
  }

  let body: {
    kind?: string;
    text?: string;
    templateId?: string;
    params?: Record<string, string>;
    mediaUrl?: string;
    scheduledAt?: string;
    timezone?: string;
    scheduleType?: string;
    recurrence?: unknown;
    schedule?: unknown;
    scheduleName?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return bad("Enter a message or choose a template.");
  }

  const schedulePayload =
    body.kind === "template" || body.templateId
      ? {
          to: conversation.phone,
          type: "template",
          templateId: body.templateId,
          params: body.params,
          mediaUrl: body.mediaUrl,
        }
      : { to: conversation.phone, type: "text", text: body.text };
  const schedule = await scheduleFromInline(body, {
    kind: "whatsapp.message",
    payload: schedulePayload,
    name: body.scheduleName,
    createdBy: user.id,
  });
  if (schedule) return ok({ schedule }, 201);

  const config = await getMetaSettings();

  if (body.kind === "template" || body.templateId) {
    if (!body.templateId) return bad("Choose an approved template.");
    const template = await getTemplate(body.templateId);
    if (!template) return bad("Template not found.", 404);
    if (template.status !== "APPROVED") return bad("Only approved templates can be sent.", 400);
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries(body.params || {})) {
      if (typeof value === "string") values[key] = value;
    }
    const missing = extractVariables(template.body_text).filter((key) => !values[key]?.trim());
    if (missing.length > 0) {
      return bad("Fill " + missing.map((key) => "{{" + key + "}}").join(", ") + " before sending.");
    }
    if (["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type)) {
      const mediaUrl = body.mediaUrl?.trim() || template.header_media_url;
      if (!mediaUrl || !/^https:\/\//.test(mediaUrl)) {
        return bad("This template needs a public HTTPS media URL.");
      }
    }
    try {
      const result = await sendTemplateMessage(config, {
        to: conversation.phone,
        templateName: template.name,
        language: template.language,
        components: buildSendComponents(template, values, body.mediaUrl?.trim() || null),
      });
      const message = await recordOutboundMessage({
        conversationId: conversation.id,
        type: "TEMPLATE",
        body: previewBody(template.body_text, values),
        templateId: template.id,
        wamid: result.wamid,
        status: result.status,
      });
      const updated = await setConversationMode(conversation.id, "HUMAN");
      return ok({ message, conversation: updated || conversation }, 201);
    } catch (error) {
      return metaFailure(error);
    }
  }

  const text = String(body.text || "").trim();
  if (!text) return bad("Type a message first.");
  if (text.length > 4096) return bad("WhatsApp text messages are limited to 4,096 characters.");
  if (!isWindowOpen(conversation.service_window_expires_at)) {
    return bad(
      "The 24-hour customer service window is closed. Send an approved template and wait for the customer to reply.",
      409,
      { code: "WINDOW_CLOSED" }
    );
  }

  try {
    const result = await sendTextMessage(config, { to: conversation.phone, body: text });
    const message = await recordOutboundMessage({
      conversationId: conversation.id,
      type: "TEXT",
      body: text,
      wamid: result.wamid,
      status: result.status,
    });
    const updated = await setConversationMode(conversation.id, "HUMAN");
    return ok({ message, conversation: updated || conversation }, 201);
  } catch (error) {
    return metaFailure(error);
  }
}
