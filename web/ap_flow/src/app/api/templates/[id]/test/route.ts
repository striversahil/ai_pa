import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { ensureConversationForPhone, isSuppressed, recordOutboundMessage } from "@/lib/inbox";
import { bad, ok } from "@/lib/http";
import { MetaError, sendTemplateMessage } from "@/lib/meta";
import { normalizePhone } from "@/lib/phone";
import { getMetaSettings, getSendingSettings } from "@/lib/settings";
import { getTemplate } from "@/lib/templates";
import { buildSendComponents, extractVariables, previewBody } from "@/lib/template-payload";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const template = await getTemplate(id);
  if (!template) return bad("Template not found.", 404);
  if (template.status !== "APPROVED") {
    return bad("Only Meta-approved templates can be test sent.", 400);
  }

  let body: { to?: string; params?: Record<string, string>; mediaUrl?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return bad("Enter a WhatsApp number.");
  }

  const sending = await getSendingSettings();
  const phone = normalizePhone(body.to, sending.defaultCountry);
  if (!phone) return bad("Enter a valid WhatsApp number with a country code.");

  if (await isSuppressed(phone)) {
    return bad("This number opted out and cannot receive messages.", 409, { code: "OPTED_OUT" });
  }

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

  const config = await getMetaSettings();
  try {
    const result = await sendTemplateMessage(config, {
      to: phone,
      templateName: template.name,
      language: template.language,
      components: buildSendComponents(template, values, body.mediaUrl?.trim() || null),
    });
    const conversation = await ensureConversationForPhone(phone, null);
    const message = await recordOutboundMessage({
      conversationId: conversation.id,
      type: "TEMPLATE",
      body: previewBody(template.body_text, values),
      templateId: template.id,
      wamid: result.wamid,
      status: result.status,
    });
    return ok(
      {
        message,
        conversationId: conversation.id,
        wamid: result.wamid,
        status: result.status,
      },
      201
    );
  } catch (error) {
    if (error instanceof MetaError) {
      return bad(error.message, 502, { code: error.code, title: error.title });
    }
    return bad(error instanceof Error ? error.message : "Could not send the test template.", 502);
  }
}
