import { createHmac } from "node:crypto";
import type { ConnectionInfo, MetaConfig } from "./types";

type ErrorBody = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    error_user_title?: string;
    error_user_msg?: string;
  };
};

export class MetaError extends Error {
  code: number | null;
  subcode: number | null;
  title: string;
  retryable: boolean;
  httpStatus: number;

  constructor(
    message: string,
    options: {
      code?: number | null;
      subcode?: number | null;
      title?: string;
      retryable?: boolean;
      httpStatus?: number;
    } = {}
  ) {
    super(message);
    this.name = "MetaError";
    this.code = options.code ?? null;
    this.subcode = options.subcode ?? null;
    this.title = options.title ?? "Meta API error";
    this.retryable = options.retryable ?? false;
    this.httpStatus = options.httpStatus ?? 500;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryableCode(code: number | null): boolean {
  if (!code) return false;
  return [130429, 131057, 131000, 131016].includes(code);
}

export type GraphConfig = Pick<MetaConfig, "graphVersion" | "accessToken" | "appSecret">;

function graphUrl(config: GraphConfig, path: string): URL {
  const clean = path.replace(/^\/+/, "");
  return new URL("https://graph.facebook.com/" + config.graphVersion + "/" + clean);
}

export async function graphRequest<T>(
  config: GraphConfig,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  if (!config.accessToken) {
    throw new MetaError("No Meta access token is configured. Add one in Settings.", {
      code: 190,
      title: "Access token missing",
      retryable: false,
      httpStatus: 400,
    });
  }
  const url = graphUrl(config, path);
  if (config.appSecret) {
    url.searchParams.set(
      "appsecret_proof",
      createHmac("sha256", config.appSecret).update(config.accessToken).digest("hex")
    );
  }
  const headers: Record<string, string> = {
    Authorization: "Bearer " + config.accessToken,
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(25000) });
  } catch (error) {
    throw new MetaError("Could not reach Meta: " + (error instanceof Error ? error.message : "network error"), {
      title: "Network error",
      retryable: true,
      httpStatus: 503,
    });
  }
  const text = await response.text();
  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text.slice(0, 300) };
  }
  if (!response.ok) {
    const parsed = body as ErrorBody;
    const code = parsed.error?.code ?? null;
    const subcode = parsed.error?.error_subcode ?? null;
    const rawMessage = parsed.error?.message || "Meta rejected the request";
    const expired =
      code === 190 &&
      (subcode === 463 || subcode === 467 || /expired|session has expired/i.test(rawMessage));
    const invalidToken = code === 190 && !expired;
    throw new MetaError(
      expired
        ? "WhatsApp access token expired. Add a fresh permanent system-user token in Settings."
        : invalidToken
          ? "WhatsApp access token is invalid or expired. Add a fresh permanent system-user token in Settings."
          : parsed.error?.error_user_msg || rawMessage,
      {
        code,
        subcode,
        title:
          expired
            ? "Access token expired"
            : invalidToken
              ? "Access token rejected"
              : parsed.error?.error_user_title || parsed.error?.type || "Meta API error",
        retryable: retryableCode(code),
        httpStatus: response.status,
      }
    );
  }
  return body as T;
}

export async function testConnection(config: MetaConfig): Promise<ConnectionInfo> {
  const waba = await graphRequest<{ id: string; name?: string }>(
    config,
    encodeURIComponent(config.wabaId) + "?fields=id,name,account_review_status,currency"
  );
  const phone = await graphRequest<{
    id: string;
    display_phone_number?: string;
    verified_name?: string;
    quality_rating?: string;
    status?: string;
  }>(
    config,
    encodeURIComponent(config.phoneNumberId) +
      "?fields=id,display_phone_number,verified_name,quality_rating,status"
  );
  return {
    ok: true,
    wabaName: waba.name || "WhatsApp Business Account",
    wabaId: waba.id,
    phone: phone.display_phone_number || "",
    phoneNumberId: phone.id,
    verifiedName: phone.verified_name || "",
    quality: phone.quality_rating || "UNKNOWN",
    tier: "See WhatsApp Manager",
    status: phone.status || "CONNECTED",
  };
}

export async function createMetaTemplate(
  config: MetaConfig,
  payload: unknown
): Promise<{ id: string; status: string }> {
  return graphRequest<{ id: string; status: string }>(
    config,
    encodeURIComponent(config.wabaId) + "/message_templates",
    { method: "POST", body: JSON.stringify(payload) }
  );
}

export async function sendTemplateMessage(
  config: MetaConfig,
  args: {
    to: string;
    templateName: string;
    language: string;
    components: unknown[];
  }
): Promise<{ wamid: string; status: "SENT" | "DELIVERED" | "READ" }> {
  const response = await graphRequest<{ messages?: Array<{ id: string }> }>(
    config,
    encodeURIComponent(config.phoneNumberId) + "/messages",
    {
      method: "POST",
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: args.to,
        type: "template",
        template: {
          name: args.templateName,
          language: { code: args.language },
          components: args.components,
        },
      }),
    }
  );
  const wamid = response.messages?.[0]?.id;
  if (!wamid) {
    throw new MetaError("Meta accepted the request but returned no message id", {
      title: "Unexpected response",
      retryable: false,
      httpStatus: 502,
    });
  }
  return { wamid, status: "SENT" };
}

export async function sendTextMessage(
  config: MetaConfig,
  args: { to: string; body: string }
): Promise<{ wamid: string; status: "SENT" | "DELIVERED" | "READ" }> {
  const response = await graphRequest<{ messages?: Array<{ id: string }> }>(
    config,
    encodeURIComponent(config.phoneNumberId) + "/messages",
    {
      method: "POST",
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: args.to,
        type: "text",
        text: { preview_url: true, body: args.body },
      }),
    }
  );
  const wamid = response.messages?.[0]?.id;
  if (!wamid) {
    throw new MetaError("Meta accepted the request but returned no message id", {
      title: "Unexpected response",
      retryable: false,
      httpStatus: 502,
    });
  }
  return { wamid, status: "SENT" };
}

export async function uploadTemplateSample(
  config: MetaConfig,
  bytes: Buffer,
  mime: string,
  filename: string
): Promise<string> {
  if (!config.appId) {
    throw new MetaError("App ID is required to upload a media header sample.", {
      title: "App ID missing",
      httpStatus: 400,
    });
  }
  const query =
    "?file_name=" +
    encodeURIComponent(filename) +
    "&file_length=" +
    bytes.length +
    "&file_type=" +
    encodeURIComponent(mime);
  const session = await graphRequest<{ id: string }>(
    config,
    encodeURIComponent(config.appId) + "/uploads" + query,
    { method: "POST" }
  );
  const response = await fetch(
    "https://graph.facebook.com/" + config.graphVersion + "/" + session.id,
    {
      method: "POST",
      headers: {
        Authorization: "OAuth " + config.accessToken,
        "Content-Type": mime,
        file_offset: "0",
      },
      body: new Uint8Array(bytes),
      signal: AbortSignal.timeout(60000),
    }
  );
  const text = await response.text();
  let body: { h?: string; error?: { message?: string } } = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = {};
  }
  if (!response.ok || !body.h) {
    throw new MetaError(body.error?.message || "Sample upload failed", {
      title: "Media upload failed",
      httpStatus: response.status,
      retryable: response.status >= 500,
    });
  }
  return body.h;
}

export async function downloadPublicMedia(
  url: string
): Promise<{ bytes: Buffer; mime: string; filename: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new MetaError("Header media URL is invalid.", { httpStatus: 400 });
  }
  if (parsed.protocol !== "https:") {
    throw new MetaError("Header media URL must use HTTPS.", { httpStatus: 400 });
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new MetaError("Header media URL must be publicly reachable.", { httpStatus: 400 });
  }
  const response = await fetch(parsed, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) {
    throw new MetaError("Could not download header media (" + response.status + ").", {
      httpStatus: 400,
    });
  }
  const length = Number(response.headers.get("content-length") || 0);
  if (length > 20 * 1024 * 1024) {
    throw new MetaError("Header media must be smaller than 20 MB in this build.", { httpStatus: 400 });
  }
  const array = await response.arrayBuffer();
  if (array.byteLength > 20 * 1024 * 1024) {
    throw new MetaError("Header media must be smaller than 20 MB in this build.", { httpStatus: 400 });
  }
  const mime = (response.headers.get("content-type") || "application/octet-stream").split(";")[0];
  const disposition = response.headers.get("content-disposition") || "";
  const dispositionName = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)?.[1]?.trim();
  let filename = dispositionName || parsed.pathname.split("/").filter(Boolean).pop() || "header-sample";
  try {
    filename = decodeURIComponent(filename);
  } catch {
    // Keep the raw filename when the server sends malformed percent encoding.
  }
  return { bytes: Buffer.from(array), mime, filename };
}

export async function fetchInboundMedia(
  config: MetaConfig,
  mediaId: string
): Promise<{ bytes: ArrayBuffer; mime: string }> {
  if (!mediaId) {
    throw new MetaError("This message has no media attached.", { httpStatus: 404 });
  }
  const info = await graphRequest<{ url?: string; mime_type?: string; file_size?: number }>(
    config,
    encodeURIComponent(mediaId)
  );
  if (!info.url) {
    throw new MetaError("Meta did not return a download URL for this media.", {
      title: "Media unavailable",
      httpStatus: 502,
    });
  }
  let response: Response;
  try {
    response = await fetch(info.url, {
      headers: { Authorization: "Bearer " + config.accessToken },
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new MetaError("Could not download this media from Meta.", {
      title: "Media download failed",
      retryable: true,
      httpStatus: 503,
    });
  }
  if (!response.ok) {
    throw new MetaError("Meta rejected the media download (" + response.status + ").", {
      title: "Media unavailable",
      httpStatus: 502,
    });
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 20 * 1024 * 1024) {
    throw new MetaError("This media file is too large to preview.", {
      title: "Media too large",
      httpStatus: 413,
    });
  }
  return {
    bytes,
    mime: info.mime_type || response.headers.get("content-type")?.split(";")[0] || "application/octet-stream",
  };
}

export async function listSubscribedApps(
  config: MetaConfig
): Promise<Array<{ id: string; name: string }>> {
  if (!config.wabaId) return [];
  const response = await graphRequest<{
    data?: Array<{
      id?: string;
      whatsapp_business_api_data?: { id?: string; name?: string };
    }>;
  }>(config, encodeURIComponent(config.wabaId) + "/subscribed_apps");
  return (response.data || []).map((item) => ({
    id: String(item.whatsapp_business_api_data?.id || item.id || ""),
    name: String(item.whatsapp_business_api_data?.name || "Subscribed app"),
  }));
}

export async function subscribeAppToWaba(config: MetaConfig): Promise<void> {
  if (!config.wabaId) throw new MetaError("Add your WhatsApp Business Account ID first.", { httpStatus: 400 });
  await graphRequest<{ success?: boolean }>(config, encodeURIComponent(config.wabaId) + "/subscribed_apps", {
    method: "POST",
  });
}

export async function fetchMetaTemplates(
  config: MetaConfig
): Promise<Array<{ id: string; name: string; status: string; category?: string; language?: string; rejected_reason?: string }>> {
  const response = await graphRequest<{
    data?: Array<{
      id: string;
      name: string;
      status: string;
      category?: string;
      language?: string;
      rejected_reason?: string;
    }>;
  }>(
    config,
    encodeURIComponent(config.wabaId) +
      "/message_templates?fields=id,name,status,category,language,rejected_reason&limit=200"
  );
  return response.data || [];
}

function messageWamid(response: { messages?: Array<{ id: string }> }): string {
  const wamid = response.messages?.[0]?.id;
  if (!wamid) {
    throw new MetaError("Meta accepted the request but returned no message id", {
      title: "Unexpected response",
      retryable: false,
      httpStatus: 502,
    });
  }
  return wamid;
}

async function postMessage(
  config: MetaConfig,
  payload: Record<string, unknown>
): Promise<{ wamid: string; status: "SENT" | "DELIVERED" | "READ" }> {
  const response = await graphRequest<{ messages?: Array<{ id: string }> }>(
    config,
    encodeURIComponent(config.phoneNumberId) + "/messages",
    { method: "POST", body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }) }
  );
  return { wamid: messageWamid(response), status: "SENT" };
}

export type WhatsAppMediaKind = "image" | "video" | "document" | "audio" | "sticker";

export async function sendMediaMessage(
  config: MetaConfig,
  args: {
    to: string;
    type: WhatsAppMediaKind;
    link?: string | null;
    mediaId?: string | null;
    caption?: string | null;
    filename?: string | null;
  }
): Promise<{ wamid: string; status: "SENT" | "DELIVERED" | "READ" }> {
  const media: Record<string, unknown> = {};
  if (args.link) media.link = args.link;
  else if (args.mediaId) media.id = args.mediaId;
  else {
    throw new MetaError("Provide a public HTTPS media link or a Meta media id.", {
      title: "Media missing",
      httpStatus: 400,
    });
  }
  if (args.caption && args.type !== "audio" && args.type !== "sticker") media.caption = args.caption;
  if (args.filename && args.type === "document") media.filename = args.filename;
  return postMessage(config, { to: args.to, type: args.type, [args.type]: media });
}

export async function sendInteractiveMessage(
  config: MetaConfig,
  args: {
    to: string;
    interactive: Record<string, unknown>;
  }
): Promise<{ wamid: string; status: "SENT" | "DELIVERED" | "READ" }> {
  return postMessage(config, { to: args.to, type: "interactive", interactive: args.interactive });
}

export async function sendLocationMessage(
  config: MetaConfig,
  args: {
    to: string;
    latitude: number;
    longitude: number;
    name?: string | null;
    address?: string | null;
  }
): Promise<{ wamid: string; status: "SENT" | "DELIVERED" | "READ" }> {
  const location: Record<string, unknown> = {
    latitude: args.latitude,
    longitude: args.longitude,
  };
  if (args.name) location.name = args.name;
  if (args.address) location.address = args.address;
  return postMessage(config, { to: args.to, type: "location", location });
}

export async function sendContactsMessage(
  config: MetaConfig,
  args: { to: string; contacts: unknown[] }
): Promise<{ wamid: string; status: "SENT" | "DELIVERED" | "READ" }> {
  return postMessage(config, { to: args.to, type: "contacts", contacts: args.contacts });
}

export async function sendReactionMessage(
  config: MetaConfig,
  args: { to: string; messageId: string; emoji: string }
): Promise<{ wamid: string; status: "SENT" | "DELIVERED" | "READ" }> {
  return postMessage(config, {
    to: args.to,
    type: "reaction",
    reaction: { message_id: args.messageId, emoji: args.emoji },
  });
}

export async function markMessageRead(
  config: MetaConfig,
  args: { messageId: string; typingIndicator?: boolean }
): Promise<{ success: true }> {
  const payload: Record<string, unknown> = {
    messaging_product: "whatsapp",
    status: "read",
    message_id: args.messageId,
  };
  if (args.typingIndicator) payload.typing_indicator = { type: "text" };
  await graphRequest<{ success?: boolean }>(
    config,
    encodeURIComponent(config.phoneNumberId) + "/messages",
    { method: "POST", body: JSON.stringify(payload) }
  );
  return { success: true };
}

export async function uploadMedia(
  config: MetaConfig,
  args: { bytes: Uint8Array; mime: string; filename: string }
): Promise<{ id: string }> {
  if (!config.accessToken) {
    throw new MetaError("No Meta access token is configured. Add one in Settings.", {
      code: 190,
      title: "Access token missing",
      httpStatus: 400,
    });
  }
  if (!config.phoneNumberId) {
    throw new MetaError("Add your WhatsApp phone number ID first.", { httpStatus: 400 });
  }
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", args.mime);
  form.set(
    "file",
    new Blob([args.bytes as unknown as BlobPart], { type: args.mime }),
    args.filename || "upload"
  );
  let url = "https://graph.facebook.com/" + config.graphVersion + "/" + encodeURIComponent(config.phoneNumberId) + "/media";
  if (config.appSecret) {
    const proof = createHmac("sha256", config.appSecret).update(config.accessToken).digest("hex");
    url += "?appsecret_proof=" + proof;
  }
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + config.accessToken },
    body: form,
    signal: AbortSignal.timeout(60000),
  });
  const text = await response.text();
  let body: { id?: string; error?: { message?: string; code?: number; error_user_title?: string } } = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = {};
  }
  if (!response.ok || !body.id) {
    throw new MetaError(body.error?.message || "Media upload failed", {
      code: body.error?.code ?? null,
      title: body.error?.error_user_title || "Media upload failed",
      httpStatus: response.status,
    });
  }
  return { id: body.id };
}

export async function getMediaInfo(
  config: MetaConfig,
  mediaId: string
): Promise<{ id?: string; url?: string; mime_type?: string; file_size?: number }> {
  return graphRequest<{ id?: string; url?: string; mime_type?: string; file_size?: number }>(
    config,
    encodeURIComponent(mediaId) + "?fields=id,mime_type,sha256,file_size,url"
  );
}

export async function getPhoneNumberInfo(config: MetaConfig): Promise<Record<string, unknown>> {
  return graphRequest<Record<string, unknown>>(
    config,
    encodeURIComponent(config.phoneNumberId) +
      "?fields=id,display_phone_number,verified_name,quality_rating,status,code_verification_status"
  );
}

export async function deleteMetaTemplate(config: MetaConfig, name: string): Promise<{ success?: boolean }> {
  return graphRequest<{ success?: boolean }>(
    config,
    encodeURIComponent(config.wabaId) + "/message_templates?name=" + encodeURIComponent(name),
    { method: "DELETE" }
  );
}
