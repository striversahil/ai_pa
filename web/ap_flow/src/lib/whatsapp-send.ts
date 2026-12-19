import { ApiError } from "./api-http";
import {
  ensureConversationForPhone,
  getConversationByPhone,
  isSuppressed,
  recordOutboundMessage,
  setConversationMode,
} from "./inbox";
import { isWindowOpen } from "./inbox-utils";
import { normalizePhone } from "./phone";
import { getSendingSettings, getMetaSettings } from "./settings";
import { getTemplate, getTemplateByName } from "./templates";
import {
  buildSendComponents,
  extractVariables,
  previewBody,
} from "./template-payload";
import {
  markMessageRead,
  sendContactsMessage,
  sendInteractiveMessage,
  sendLocationMessage,
  sendMediaMessage,
  sendReactionMessage,
  sendTemplateMessage,
  sendTextMessage,
  type WhatsAppMediaKind,
} from "./meta";
import type { ConversationRecord, MessageRecord, TemplateRecord } from "./types";

export interface DirectSendResult {
  message: MessageRecord;
  conversation: ConversationRecord;
  wamid: string;
  status: string;
}

export interface DirectSendInput {
  to?: unknown;
  type?: unknown;
  text?: unknown;
  templateId?: unknown;
  templateName?: unknown;
  language?: unknown;
  params?: unknown;
  mediaUrl?: unknown;
  mediaId?: unknown;
  mediaType?: unknown;
  link?: unknown;
  caption?: unknown;
  filename?: unknown;
  interactive?: unknown;
  location?: unknown;
  contacts?: unknown;
  messageId?: unknown;
  reaction?: unknown;
  emoji?: unknown;
}

async function recipientPhone(raw: unknown): Promise<string> {
  const sending = await getSendingSettings();
  const phone = normalizePhone(String(raw || "").trim(), sending.defaultCountry);
  if (!phone) {
    throw new ApiError(
      "Enter a valid WhatsApp number with a country code.",
      400,
      "INVALID_PHONE"
    );
  }
  return phone;
}

function paramMap(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string") out[key] = item;
  }
  return out;
}

async function assertNotSuppressed(phone: string): Promise<void> {
  if (await isSuppressed(phone)) {
    throw new ApiError("This contact opted out. Remove the suppression before sending.", 409, "OPTED_OUT");
  }
}

async function assertWindowOpen(phone: string): Promise<ConversationRecord> {
  const conversation = await getConversationByPhone(phone);
  if (!conversation || !isWindowOpen(conversation.service_window_expires_at)) {
    throw new ApiError(
      "The 24-hour customer service window is closed. Send an approved template and wait for the customer to reply.",
      409,
      "WINDOW_CLOSED"
    );
  }
  return conversation;
}

async function finishSend(args: {
  conversation: ConversationRecord;
  type: string;
  body: string;
  templateId?: string | null;
  wamid: string;
  status: string;
}): Promise<DirectSendResult> {
  const message = await recordOutboundMessage({
    conversationId: args.conversation.id,
    type: args.type,
    body: args.body,
    templateId: args.templateId || null,
    wamid: args.wamid,
    status: "SENT",
  });
  const updated = (await setConversationMode(args.conversation.id, "HUMAN")) || args.conversation;
  return { message, conversation: updated, wamid: args.wamid, status: args.status };
}

async function resolveTemplate(input: DirectSendInput): Promise<TemplateRecord> {
  const id = typeof input.templateId === "string" ? input.templateId.trim() : "";
  const name = typeof input.templateName === "string" ? input.templateName.trim() : "";
  const language = typeof input.language === "string" ? input.language.trim() : "";
  const template = id
    ? await getTemplate(id)
    : name
      ? await getTemplateByName(name, language || null)
      : null;
  if (!template) throw new ApiError("Template not found.", 404, "TEMPLATE_NOT_FOUND");
  if (template.status !== "APPROVED") {
    throw new ApiError("Only approved templates can be sent.", 400, "TEMPLATE_NOT_APPROVED");
  }
  return template;
}

async function sendTemplate(input: DirectSendInput, phone: string): Promise<DirectSendResult> {
  const template = await resolveTemplate(input);
  const values = paramMap(input.params);
  const missing = extractVariables(template.body_text).filter((key) => !values[key]?.trim());
  if (missing.length > 0) {
    throw new ApiError(
      "Fill " + missing.map((key) => "{{" + key + "}}").join(", ") + " before sending.",
      400,
      "MISSING_VARIABLES"
    );
  }
  const mediaUrl = typeof input.mediaUrl === "string" ? input.mediaUrl.trim() : "";
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type)) {
    const url = mediaUrl || template.header_media_url;
    if (!url || !/^https:\/\//.test(url)) {
      throw new ApiError("This template needs a public HTTPS media URL.", 400, "INVALID_MEDIA_URL");
    }
  }
  const config = await getMetaSettings();
  const result = await sendTemplateMessage(config, {
    to: phone,
    templateName: template.name,
    language: template.language,
    components: buildSendComponents(template, values, mediaUrl || null),
  });
  const conversation = await ensureConversationForPhone(phone, null);
  return finishSend({
    conversation,
    type: "TEMPLATE",
    body: previewBody(template.body_text, values),
    templateId: template.id,
    wamid: result.wamid,
    status: result.status,
  });
}

async function sendText(input: DirectSendInput, phone: string): Promise<DirectSendResult> {
  const text = String(input.text || "").trim();
  if (!text) throw new ApiError("Type a message first.", 400, "TEXT_REQUIRED");
  if (text.length > 4096) {
    throw new ApiError("WhatsApp text messages are limited to 4,096 characters.", 400, "TEXT_TOO_LONG");
  }
  const conversation = await assertWindowOpen(phone);
  const config = await getMetaSettings();
  const result = await sendTextMessage(config, { to: phone, body: text });
  return finishSend({ conversation, type: "TEXT", body: text, wamid: result.wamid, status: result.status });
}

async function sendMedia(input: DirectSendInput, phone: string): Promise<DirectSendResult> {
  const rawType = String(input.mediaType || input.type || "").trim().toLowerCase();
  const allowed: WhatsAppMediaKind[] = ["image", "video", "document", "audio", "sticker"];
  if (!allowed.includes(rawType as WhatsAppMediaKind)) {
    throw new ApiError("mediaType must be image, video, document, audio or sticker.", 400, "INVALID_MEDIA_TYPE");
  }
  const type = rawType as WhatsAppMediaKind;
  const link = String(input.link || input.mediaUrl || "").trim();
  const mediaId = String(input.mediaId || "").trim();
  if (link && !/^https:\/\//.test(link)) {
    throw new ApiError("Media link must use HTTPS.", 400, "INVALID_MEDIA_URL");
  }
  if (!link && !mediaId) {
    throw new ApiError("Provide a public HTTPS link or a Meta media id.", 400, "MEDIA_REQUIRED");
  }
  const conversation = await assertWindowOpen(phone);
  const config = await getMetaSettings();
  const caption = typeof input.caption === "string" ? input.caption.trim() : "";
  const filename = typeof input.filename === "string" ? input.filename.trim() : "";
  const result = await sendMediaMessage(config, {
    to: phone,
    type,
    link: link || null,
    mediaId: mediaId || null,
    caption: caption || null,
    filename: filename || null,
  });
  const label = "[" + type.charAt(0).toUpperCase() + type.slice(1) + "]" + (caption ? " " + caption : "");
  return finishSend({
    conversation,
    type: type.toUpperCase(),
    body: label,
    wamid: result.wamid,
    status: result.status,
  });
}

async function sendInteractive(input: DirectSendInput, phone: string): Promise<DirectSendResult> {
  const interactive =
    input.interactive && typeof input.interactive === "object" && !Array.isArray(input.interactive)
      ? (input.interactive as Record<string, unknown>)
      : null;
  if (!interactive || !interactive.type) {
    throw new ApiError("Provide an interactive object with a type (button, list or cta_url).", 400, "INTERACTIVE_REQUIRED");
  }
  const body = interactive.body as { text?: unknown } | undefined;
  const label = body && typeof body.text === "string" ? body.text : "[Interactive]";
  const conversation = await assertWindowOpen(phone);
  const config = await getMetaSettings();
  const result = await sendInteractiveMessage(config, { to: phone, interactive });
  return finishSend({
    conversation,
    type: "INTERACTIVE",
    body: label,
    wamid: result.wamid,
    status: result.status,
  });
}

async function sendLocation(input: DirectSendInput, phone: string): Promise<DirectSendResult> {
  const location: Record<string, unknown> =
    input.location && typeof input.location === "object" && !Array.isArray(input.location)
      ? (input.location as Record<string, unknown>)
      : (input as Record<string, unknown>);
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new ApiError("Provide numeric latitude and longitude.", 400, "LOCATION_REQUIRED");
  }
  const conversation = await assertWindowOpen(phone);
  const config = await getMetaSettings();
  const name = typeof location.name === "string" ? location.name.trim() : "";
  const result = await sendLocationMessage(config, {
    to: phone,
    latitude,
    longitude,
    name: name ? name.slice(0, 200) : null,
    address: typeof location.address === "string" ? location.address.trim().slice(0, 300) : null,
  });
  const label = "[Location]" + (name ? " " + name : "");
  return finishSend({
    conversation,
    type: "LOCATION",
    body: label,
    wamid: result.wamid,
    status: result.status,
  });
}

async function sendContacts(input: DirectSendInput, phone: string): Promise<DirectSendResult> {
  const contacts = Array.isArray(input.contacts) ? input.contacts : [];
  if (contacts.length === 0) {
    throw new ApiError("Provide at least one contact object.", 400, "CONTACTS_REQUIRED");
  }
  const conversation = await assertWindowOpen(phone);
  const config = await getMetaSettings();
  const result = await sendContactsMessage(config, { to: phone, contacts });
  return finishSend({
    conversation,
    type: "CONTACTS",
    body: "[Contacts] " + contacts.length + " shared",
    wamid: result.wamid,
    status: result.status,
  });
}

async function sendReaction(input: DirectSendInput, phone: string): Promise<DirectSendResult> {
  const reaction: Record<string, unknown> =
    input.reaction && typeof input.reaction === "object" && !Array.isArray(input.reaction)
      ? (input.reaction as Record<string, unknown>)
      : (input as Record<string, unknown>);
  const messageId = String(reaction.messageId || reaction.message_id || "").trim();
  const emoji = String(reaction.emoji || "").trim();
  if (!messageId) throw new ApiError("messageId is required for a reaction.", 400, "MESSAGE_ID_REQUIRED");
  if (!emoji) throw new ApiError("emoji is required for a reaction.", 400, "EMOJI_REQUIRED");
  const conversation = await assertWindowOpen(phone);
  const config = await getMetaSettings();
  const result = await sendReactionMessage(config, { to: phone, messageId, emoji });
  return finishSend({
    conversation,
    type: "REACTION",
    body: "[Reaction] " + emoji,
    wamid: result.wamid,
    status: result.status,
  });
}

export async function sendDirectMessage(input: DirectSendInput): Promise<DirectSendResult> {
  const phone = await recipientPhone(input.to);
  const type = String(input.type || (input.templateId || input.templateName ? "template" : "text")).toLowerCase();
  await assertNotSuppressed(phone);
  if (type === "template") return sendTemplate(input, phone);
  if (type === "text") return sendText(input, phone);
  if (["image", "video", "document", "audio", "sticker", "media"].includes(type)) {
    return sendMedia({ ...input, type: type === "media" ? input.mediaType : type }, phone);
  }
  if (type === "interactive") return sendInteractive(input, phone);
  if (type === "location") return sendLocation(input, phone);
  if (type === "contacts") return sendContacts(input, phone);
  if (type === "reaction") return sendReaction(input, phone);
  throw new ApiError(
    "Unsupported message type. Use text, template, image, video, document, audio, sticker, interactive, location, contacts or reaction.",
    400,
    "UNSUPPORTED_MESSAGE_TYPE"
  );
}

export async function markReadByMessageId(input: {
  messageId?: unknown;
  typingIndicator?: unknown;
}): Promise<{ success: true; messageId: string }> {
  const messageId = String(input.messageId || "").trim();
  if (!messageId) throw new ApiError("messageId is required.", 400, "MESSAGE_ID_REQUIRED");
  const config = await getMetaSettings();
  await markMessageRead(config, { messageId, typingIndicator: Boolean(input.typingIndicator) });
  return { success: true, messageId };
}

export async function getWhatsAppWindow(rawPhone: unknown): Promise<{
  phone: string;
  window_open: boolean;
  expires_at: string | null;
  opted_out: boolean;
  conversation_id: string | null;
  lead_id: string | null;
}> {
  const phone = await recipientPhone(rawPhone);
  const conversation = await getConversationByPhone(phone);
  return {
    phone,
    window_open: isWindowOpen(conversation?.service_window_expires_at),
    expires_at: conversation?.service_window_expires_at || null,
    opted_out: await isSuppressed(phone),
    conversation_id: conversation?.id || null,
    lead_id: conversation?.lead_id || null,
  };
}
