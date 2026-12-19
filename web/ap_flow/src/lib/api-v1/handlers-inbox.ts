import { NextResponse } from "next/server";
import { ApiError, apiOk, intQuery } from "../api-http";
import {
  getConversation,
  getInboxCounts,
  getMessage,
  listConversations,
  listMessages,
  markConversationRead,
  openConversationForPhone,
  renameConversation,
  setConversationMode,
} from "../inbox";
import { parseInboxQuery } from "../lead-utils";
import { getLeadDetail } from "../leads";
import { normalizePhone } from "../phone";
import { getSendingSettings, getMetaSettings } from "../settings";
import { fetchInboundMedia } from "../meta";
import { sendDirectMessage, type DirectSendInput } from "../whatsapp-send";
import { scheduleFromInline, stripInlineScheduleFields } from "../scheduler/service";
import type { ConversationMode } from "../types";
import type { ApiRouteDef } from "./types";

async function listConversationsHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const query = parseInboxQuery(ctx.query);
  const options = {
    ...query,
    limit: intQuery(ctx.query.get("limit"), 100, 1, 100),
    offset: intQuery(ctx.query.get("offset"), 0, 0, 100000),
  };
  const [conversations, counts] = await Promise.all([listConversations(options), getInboxCounts()]);
  return apiOk({ conversations, counts }, 200, {
    limit: options.limit,
    offset: options.offset,
    returned: conversations.length,
  });
}

async function countsHandler(): Promise<NextResponse> {
  return apiOk(await getInboxCounts());
}

async function openConversationHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const rawPhone = String(body.phone || "").trim();
  if (!rawPhone) throw new ApiError("Enter a phone number to start a chat.", 400, "PHONE_REQUIRED");
  const name = String(body.name || "").trim().slice(0, 80) || null;
  const sending = await getSendingSettings();
  const phone = normalizePhone(rawPhone, sending.defaultCountry);
  if (!phone) throw new ApiError("That number is not valid. Include the country code.", 400, "INVALID_PHONE");
  const result = await openConversationForPhone(phone, name);
  return apiOk(result, result.created ? 201 : 200);
}

async function getConversationHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const conversation = await getConversation(ctx.params.id);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "NOT_FOUND");
  const before = ctx.query.get("before");
  const limit = intQuery(ctx.query.get("limit"), 100, 1, 200);
  const [messages, lead] = await Promise.all([
    listMessages(conversation.id, before, limit),
    conversation.lead_id ? getLeadDetail(conversation.lead_id) : Promise.resolve(null),
  ]);
  return apiOk({ conversation, messages, lead });
}

async function renameConversationHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const conversation = await getConversation(ctx.params.id);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "NOT_FOUND");
  const name = String(ctx.body.name || "").trim().slice(0, 80);
  if (!name) throw new ApiError("Add a contact name.", 400, "NAME_REQUIRED");
  const updated = await renameConversation(ctx.params.id, name);
  if (!updated) throw new ApiError("Conversation not found.", 404, "NOT_FOUND");
  return apiOk({ conversation: updated });
}

async function readConversationHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const conversation = await markConversationRead(ctx.params.id);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "NOT_FOUND");
  return apiOk({ conversation });
}

async function modeHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const mode = String(ctx.body.mode || "").toUpperCase() as ConversationMode;
  if (mode !== "AUTO" && mode !== "HUMAN") throw new ApiError("Mode must be AUTO or HUMAN.", 400, "INVALID_MODE");
  const conversation = await setConversationMode(ctx.params.id, mode);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "NOT_FOUND");
  return apiOk({ conversation });
}

async function listMessagesHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const conversation = await getConversation(ctx.params.id);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "NOT_FOUND");
  const before = ctx.query.get("before");
  const limit = intQuery(ctx.query.get("limit"), 100, 1, 200);
  const messages = await listMessages(conversation.id, before, limit);
  return apiOk({ messages });
}

async function sendMessageHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const conversation = await getConversation(ctx.params.id);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "NOT_FOUND");
  if (conversation.channel !== "WHATSAPP") {
    throw new ApiError(
      "This lead arrived from another channel. Replies are sent from that channel, not WhatsApp.",
      409,
      "CHANNEL_READ_ONLY"
    );
  }
  const payload = { ...stripInlineScheduleFields(ctx.body), to: conversation.phone } as DirectSendInput;
  if (!payload.type && ctx.body.kind) payload.type = ctx.body.kind;
  const schedule = await scheduleFromInline(ctx.body, {
    kind: "whatsapp.message",
    payload: payload as Record<string, unknown>,
    createdBy: ctx.key?.id || null,
  });
  if (schedule) return apiOk({ schedule }, 201);
  const result = await sendDirectMessage(payload);
  return apiOk(result, 201);
}

async function conversationMediaHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const conversation = await getConversation(ctx.params.id);
  if (!conversation) throw new ApiError("Conversation not found.", 404, "NOT_FOUND");
  const message = await getMessage(ctx.params.messageId, ctx.params.id);
  if (!message?.media_id) throw new ApiError("Media not found.", 404, "MEDIA_NOT_FOUND");
  try {
    const config = await getMetaSettings();
    const media = await fetchInboundMedia(config, message.media_id);
    const disposition = ["IMAGE", "STICKER", "VIDEO", "AUDIO"].includes(message.type) ? "inline" : "attachment";
    return new NextResponse(media.bytes, {
      headers: {
        "Content-Type": media.mime,
        "Content-Length": String(media.bytes.byteLength),
        "Content-Disposition": disposition + '; filename="whatsapp-media"',
        "Cache-Control": "private, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    throw new ApiError(
      error instanceof Error ? error.message : "Media unavailable.",
      502,
      "MEDIA_UNAVAILABLE"
    );
  }
}

export const inboxRoutes: ApiRouteDef[] = [
  { method: "GET", path: "conversations", tag: "Inbox", summary: "List conversations with filters and counts", scope: "read", handler: listConversationsHandler },
  { method: "GET", path: "conversations/counts", tag: "Inbox", summary: "Inbox counts (all, unread, open, needs template)", scope: "read", handler: countsHandler },
  { method: "POST", path: "conversations", tag: "Inbox", summary: "Open or create a WhatsApp conversation by phone", scope: "inbox:write", handler: openConversationHandler },
  { method: "GET", path: "conversations/:id", tag: "Inbox", summary: "Get conversation, messages and lead detail", scope: "read", handler: getConversationHandler },
  { method: "PATCH", path: "conversations/:id", tag: "Inbox", summary: "Rename the conversation contact", scope: "inbox:write", handler: renameConversationHandler },
  { method: "POST", path: "conversations/:id/read", tag: "Inbox", summary: "Mark conversation as read", scope: "inbox:write", handler: readConversationHandler },
  { method: "POST", path: "conversations/:id/mode", tag: "Inbox", summary: "Set conversation mode (AUTO or HUMAN)", scope: "inbox:write", handler: modeHandler },
  { method: "GET", path: "conversations/:id/messages", tag: "Inbox", summary: "List messages in a conversation", scope: "read", handler: listMessagesHandler },
  { method: "POST", path: "conversations/:id/messages", tag: "Inbox", summary: "Send a WhatsApp message in a conversation (text, template, media, interactive and more)", scope: "whatsapp:send", handler: sendMessageHandler },
  { method: "GET", path: "conversations/:id/messages/:messageId/media", tag: "Inbox", summary: "Download inbound WhatsApp media via authenticated proxy", scope: "read", handler: conversationMediaHandler },
];
