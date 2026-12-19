import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { ApiError, apiOk } from "../api-http";
import { q } from "../db";
import { normalizePhone } from "../phone";
import { getMetaSettings, getSendingSettings } from "../settings";
import { getPhoneNumberInfo, listSubscribedApps, subscribeAppToWaba, testConnection, uploadMedia } from "../meta";
import { fetchInboundMedia } from "../meta";
import {
  getWhatsAppWindow,
  markReadByMessageId,
  sendDirectMessage,
  type DirectSendInput,
} from "../whatsapp-send";
import { scheduleFromInline, stripInlineScheduleFields } from "../scheduler/service";
import type { ApiRouteDef } from "./types";

async function windowHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk(await getWhatsAppWindow(ctx.query.get("phone")));
}

async function phoneHandler(): Promise<NextResponse> {
  const config = await getMetaSettings();
  return apiOk({ phone: await getPhoneNumberInfo(config) });
}

async function statusHandler(): Promise<NextResponse> {
  const config = await getMetaSettings();
  return apiOk({ connection: await testConnection(config) });
}

async function subscribeHandler(): Promise<NextResponse> {
  const config = await getMetaSettings();
  await subscribeAppToWaba(config);
  return apiOk({ subscribed_apps: await listSubscribedApps(config) });
}

async function sendUnified(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const payload = stripInlineScheduleFields(ctx.body);
  const schedule = await scheduleFromInline(ctx.body, {
    kind: "whatsapp.message",
    payload,
    createdBy: ctx.key?.id || null,
  });
  if (schedule) return apiOk({ schedule }, 201);
  return apiOk(await sendDirectMessage(payload as DirectSendInput), 201);
}

async function sendTyped(ctx: Parameters<ApiRouteDef["handler"]>[0], type: string): Promise<NextResponse> {
  const payload = { ...stripInlineScheduleFields(ctx.body), type };
  const schedule = await scheduleFromInline(ctx.body, {
    kind: "whatsapp.message",
    payload,
    createdBy: ctx.key?.id || null,
  });
  if (schedule) return apiOk({ schedule }, 201);
  return apiOk(await sendDirectMessage(payload as DirectSendInput), 201);
}

async function sendText(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return sendTyped(ctx, "text");
}

async function sendTemplate(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return sendTyped(ctx, "template");
}

async function sendMedia(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const mediaType = String(ctx.body.mediaType || ctx.body.type || "").toLowerCase();
  return sendTyped(ctx, mediaType || "media");
}

async function sendInteractive(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return sendTyped(ctx, "interactive");
}

async function sendLocation(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return sendTyped(ctx, "location");
}

async function sendContacts(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return sendTyped(ctx, "contacts");
}

async function sendReaction(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return sendTyped(ctx, "reaction");
}

async function markRead(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk(await markReadByMessageId(ctx.body));
}

async function uploadMediaHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  let form: FormData;
  try {
    form = await ctx.request.formData();
  } catch {
    throw new ApiError("Upload a multipart form with a file field.", 400, "INVALID_FORM");
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    throw new ApiError("Choose a file to upload.", 400, "FILE_REQUIRED");
  }
  if (file.size > 100 * 1024 * 1024) {
    throw new ApiError("File is too large.", 400, "FILE_TOO_LARGE");
  }
  const config = await getMetaSettings();
  const uploaded = await uploadMedia(config, {
    bytes: new Uint8Array(await file.arrayBuffer()),
    mime: (file.type || "application/octet-stream").toLowerCase(),
    filename: file.name || "upload",
  });
  return apiOk({ media_id: uploaded.id, mime: file.type, size: file.size }, 201);
}

async function downloadMediaHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const config = await getMetaSettings();
  try {
    const media = await fetchInboundMedia(config, ctx.params.mediaId);
    return new NextResponse(media.bytes, {
      headers: {
        "Content-Type": media.mime,
        "Content-Length": String(media.bytes.byteLength),
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    throw new ApiError(error instanceof Error ? error.message : "Media unavailable.", 502, "MEDIA_UNAVAILABLE");
  }
}

async function listSuppressions(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const limit = Math.max(1, Math.min(500, Number(ctx.query.get("limit") || 200) || 200));
  const rows = await q("SELECT * FROM suppressions ORDER BY created_at DESC LIMIT $1", [limit]);
  return apiOk({ suppressions: rows.rows });
}

async function addSuppression(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const sending = await getSendingSettings();
  const phone = normalizePhone(String(ctx.body.phone || ""), sending.defaultCountry);
  if (!phone) throw new ApiError("Enter a valid phone number in international format.", 400, "INVALID_PHONE");
  const reason = String(ctx.body.reason || "Manual opt-out").trim().slice(0, 200) || "Manual opt-out";
  await q(
    "INSERT INTO suppressions (id, phone, reason, source) VALUES ($1,$2,$3,'api') ON CONFLICT (phone) DO NOTHING",
    [randomUUID(), phone, reason]
  );
  return apiOk({ ok: true, phone, reason }, 201);
}

async function deleteSuppression(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const sending = await getSendingSettings();
  const phone = normalizePhone(ctx.query.get("phone") || String(ctx.body.phone || ""), sending.defaultCountry);
  if (!phone) throw new ApiError("Invalid phone number.", 400, "INVALID_PHONE");
  await q("DELETE FROM suppressions WHERE phone = $1", [phone]);
  return apiOk({ ok: true, phone });
}

export const whatsappRoutes: ApiRouteDef[] = [
  { method: "GET", path: "whatsapp/window", tag: "WhatsApp", summary: "Check the 24-hour window and opt-out status for a phone", scope: "read", handler: windowHandler },
  { method: "GET", path: "whatsapp/phone", tag: "WhatsApp", summary: "Get the connected WhatsApp phone number details", scope: "read", handler: phoneHandler },
  { method: "GET", path: "whatsapp/status", tag: "WhatsApp", summary: "Test the WhatsApp Cloud API connection", scope: "read", handler: statusHandler },
  { method: "POST", path: "whatsapp/subscribe", tag: "WhatsApp", summary: "Subscribe the app to the WhatsApp Business Account", scope: "whatsapp:manage", handler: subscribeHandler },
  { method: "POST", path: "whatsapp/messages", tag: "WhatsApp", summary: "Send any WhatsApp message type (text, template, media, interactive, location, contacts, reaction)", scope: "whatsapp:send", handler: sendUnified },
  { method: "POST", path: "whatsapp/messages/text", tag: "WhatsApp", summary: "Send a free-form text message (24-hour window required)", scope: "whatsapp:send", handler: sendText },
  { method: "POST", path: "whatsapp/messages/template", tag: "WhatsApp", summary: "Send an approved template message", scope: "whatsapp:send", handler: sendTemplate },
  { method: "POST", path: "whatsapp/messages/media", tag: "WhatsApp", summary: "Send an image, video, document, audio or sticker", scope: "whatsapp:send", handler: sendMedia },
  { method: "POST", path: "whatsapp/messages/interactive", tag: "WhatsApp", summary: "Send an interactive buttons, list or CTA URL message", scope: "whatsapp:send", handler: sendInteractive },
  { method: "POST", path: "whatsapp/messages/location", tag: "WhatsApp", summary: "Send a location message", scope: "whatsapp:send", handler: sendLocation },
  { method: "POST", path: "whatsapp/messages/contacts", tag: "WhatsApp", summary: "Send contact cards", scope: "whatsapp:send", handler: sendContacts },
  { method: "POST", path: "whatsapp/messages/reaction", tag: "WhatsApp", summary: "React to a WhatsApp message", scope: "whatsapp:send", handler: sendReaction },
  { method: "POST", path: "whatsapp/messages/read", tag: "WhatsApp", summary: "Mark a message as read and optionally show a typing indicator", scope: "whatsapp:manage", handler: markRead },
  { method: "POST", path: "whatsapp/media", tag: "WhatsApp", summary: "Upload media to Meta and return a media id", scope: "whatsapp:send", handler: uploadMediaHandler },
  { method: "GET", path: "whatsapp/media/:mediaId", tag: "WhatsApp", summary: "Download media from Meta by media id", scope: "read", handler: downloadMediaHandler },
  { method: "GET", path: "whatsapp/suppressions", tag: "WhatsApp", summary: "List WhatsApp opt-out suppressions", scope: "read", handler: listSuppressions },
  { method: "POST", path: "whatsapp/suppressions", tag: "WhatsApp", summary: "Add a WhatsApp suppression", scope: "whatsapp:manage", handler: addSuppression },
  { method: "DELETE", path: "whatsapp/suppressions", tag: "WhatsApp", summary: "Remove a WhatsApp suppression", scope: "whatsapp:manage", handler: deleteSuppression },
];
