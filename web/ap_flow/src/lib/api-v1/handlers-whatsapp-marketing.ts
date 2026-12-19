import { NextResponse } from "next/server";
import { ApiError, apiOk, intQuery } from "../api-http";
import { toCsv, parseTemplateBody } from "../api";
import { q } from "../db";
import {
  cancelCampaign,
  campaignStats,
  createCampaign,
  createCampaignFromRecipients,
  listCampaigns,
  listRecipients,
  pauseCampaign,
  resumeCampaign,
  startCampaign,
} from "../campaigns";
import { createImportFromFile, getImportSummary, validateImport } from "../imports";
import {
  createTemplate,
  duplicateTemplate,
  getTemplate,
  getTemplateCounts,
  getTemplateEvents,
  listTemplates,
  submitTemplate,
  syncTemplates,
  updateTemplate,
} from "../templates";
import { buildSendComponents, extractVariables, previewBody } from "../template-payload";
import { ensureConversationForPhone, isSuppressed, recordOutboundMessage } from "../inbox";
import { MetaError, sendTemplateMessage } from "../meta";
import { normalizePhone } from "../phone";
import { getMetaSettings, getSendingSettings } from "../settings";
import { scheduleFromInline } from "../scheduler/service";
import type { ApiRouteDef } from "./types";

async function listTemplatesHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const status = (ctx.query.get("status") || "ALL").toUpperCase();
  const [templates, counts] = await Promise.all([listTemplates(status), getTemplateCounts()]);
  return apiOk({ templates, counts });
}

async function createTemplateHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const template = await createTemplate(parseTemplateBody(ctx.body), ctx.body.submit !== false);
  return apiOk({ template }, 201);
}

async function getTemplateHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const template = await getTemplate(ctx.params.id);
  if (!template) throw new ApiError("Template not found.", 404, "NOT_FOUND");
  return apiOk({ template, events: await getTemplateEvents(template.id) });
}

async function patchTemplateHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const template = await updateTemplate(ctx.params.id, parseTemplateBody(ctx.body));
  return apiOk({ template });
}

async function deleteTemplateHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const template = await getTemplate(ctx.params.id);
  if (!template) throw new ApiError("Template not found.", 404, "NOT_FOUND");
  if (template.status !== "DRAFT") throw new ApiError("Only drafts can be deleted.", 400, "ONLY_DRAFTS");
  await q("DELETE FROM templates WHERE id = $1", [template.id]);
  return apiOk({ ok: true });
}

async function submitTemplateHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ template: await submitTemplate(ctx.params.id) });
}

async function duplicateTemplateHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ template: await duplicateTemplate(ctx.params.id) }, 201);
}

async function syncTemplatesHandler(): Promise<NextResponse> {
  return apiOk(await syncTemplates());
}

async function testTemplateHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const template = await getTemplate(ctx.params.id);
  if (!template) throw new ApiError("Template not found.", 404, "NOT_FOUND");
  if (template.status !== "APPROVED") {
    throw new ApiError("Only Meta-approved templates can be test sent.", 400, "TEMPLATE_NOT_APPROVED");
  }
  const body = ctx.body;
  const scheduled = await scheduleFromInline(body, {
    kind: "whatsapp.message",
    payload: {
      to: body.to,
      type: "template",
      templateId: template.id,
      params: body.params,
      mediaUrl: body.mediaUrl,
    },
    createdBy: ctx.key?.id || null,
  });
  if (scheduled) return apiOk({ schedule: scheduled }, 201);
  const sending = await getSendingSettings();
  const phone = normalizePhone(String(body.to || ""), sending.defaultCountry);
  if (!phone) throw new ApiError("Enter a valid WhatsApp number with a country code.", 400, "INVALID_PHONE");
  if (await isSuppressed(phone)) {
    throw new ApiError("This number opted out and cannot receive messages.", 409, "OPTED_OUT");
  }
  const values: Record<string, string> = {};
  if (body.params && typeof body.params === "object" && !Array.isArray(body.params)) {
    for (const [key, value] of Object.entries(body.params as Record<string, unknown>)) {
      if (typeof value === "string") values[key] = value;
    }
  }
  const missing = extractVariables(template.body_text).filter((key) => !values[key]?.trim());
  if (missing.length > 0) {
    throw new ApiError("Fill " + missing.map((key) => "{{" + key + "}}").join(", ") + " before sending.", 400, "MISSING_VARIABLES");
  }
  const mediaUrl = typeof body.mediaUrl === "string" ? body.mediaUrl.trim() : "";
  if (["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type)) {
    const url = mediaUrl || template.header_media_url;
    if (!url || !/^https:\/\//.test(url)) throw new ApiError("This template needs a public HTTPS media URL.", 400, "INVALID_MEDIA_URL");
  }
  const config = await getMetaSettings();
  try {
    const result = await sendTemplateMessage(config, {
      to: phone,
      templateName: template.name,
      language: template.language,
      components: buildSendComponents(template, values, mediaUrl || null),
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
    return apiOk({ message, conversationId: conversation.id, wamid: result.wamid, status: result.status }, 201);
  } catch (error) {
    if (error instanceof MetaError) throw error;
    throw new ApiError(error instanceof Error ? error.message : "Could not send the test template.", 502, "SEND_FAILED");
  }
}

async function listCampaignsHandler(): Promise<NextResponse> {
  const campaigns = await listCampaigns();
  const templates = await q<{ id: string; name: string; category: string }>("SELECT id, name, category FROM templates");
  const map = new Map(templates.rows.map((row) => [row.id, row]));
  return apiOk({
    campaigns: campaigns.map((campaign) => ({
      ...campaign,
      template_name: map.get(campaign.template_id)?.name || "Template",
      category: map.get(campaign.template_id)?.category || "MARKETING",
    })),
  });
}

async function createCampaignHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const templateId = String(body.templateId || "").trim();
  if (!templateId) throw new ApiError("templateId is required.", 400, "VALIDATION_ERROR");
  const rate = Number(body.rate || 10);
  let campaign;
  if (body.importId) {
    campaign = await createCampaign({
      name: String(body.name || ""),
      templateId,
      importId: String(body.importId),
      rate,
    });
  } else if (body.recipients !== undefined) {
    campaign = await createCampaignFromRecipients({
      name: body.name ? String(body.name) : undefined,
      templateId,
      rate,
      recipients: body.recipients,
    });
  } else {
    throw new ApiError("Provide importId or a recipients array.", 400, "VALIDATION_ERROR");
  }
  const schedule = await scheduleFromInline(ctx.body, {
    kind: "whatsapp.campaign.action",
    targetId: campaign.id,
    payload: { action: "start" },
    name: ctx.body.scheduleName ? String(ctx.body.scheduleName) : undefined,
    createdBy: ctx.key?.id || null,
  });
  if (schedule) return apiOk({ campaign, schedule }, 201);
  if (body.start) campaign = await startCampaign(campaign.id);
  return apiOk({ campaign }, 201);
}

async function getCampaignHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const campaignResult = await q(
    "SELECT c.*, t.name AS template_name, t.category, t.header_type, t.body_text, t.language FROM campaigns c JOIN templates t ON t.id = c.template_id WHERE c.id = $1",
    [ctx.params.id]
  );
  const campaign = campaignResult.rows[0];
  if (!campaign) throw new ApiError("Campaign not found.", 404, "NOT_FOUND");
  const page = intQuery(ctx.query.get("page"), 1, 1, 100000);
  const status = (ctx.query.get("status") || "ALL").toUpperCase();
  const [stats, recipients] = await Promise.all([
    campaignStats(ctx.params.id),
    listRecipients(ctx.params.id, page, status, 25),
  ]);
  return apiOk(
    { campaign, stats, recipients: recipients.rows },
    200,
    { total: recipients.total, page, pageSize: 25 }
  );
}

async function campaignActionHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const action = String(ctx.body.action || "").toLowerCase();
  if (!["start", "pause", "resume", "cancel"].includes(action)) {
    throw new ApiError("Unknown campaign action.", 400, "INVALID_ACTION");
  }
  const schedule = await scheduleFromInline(ctx.body, {
    kind: "whatsapp.campaign.action",
    targetId: ctx.params.id,
    payload: { action },
    name: ctx.body.scheduleName ? String(ctx.body.scheduleName) : undefined,
    createdBy: ctx.key?.id || null,
  });
  if (schedule) return apiOk({ schedule }, 201);
  if (action === "start") return apiOk({ campaign: await startCampaign(ctx.params.id) });
  if (action === "pause") return apiOk({ campaign: await pauseCampaign(ctx.params.id) });
  if (action === "resume") return apiOk({ campaign: await resumeCampaign(ctx.params.id) });
  return apiOk({ campaign: await cancelCampaign(ctx.params.id) });
}

async function campaignRecipientsHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const page = intQuery(ctx.query.get("page"), 1, 1, 100000);
  const status = (ctx.query.get("status") || "ALL").toUpperCase();
  const result = await listRecipients(ctx.params.id, page, status, 25);
  return apiOk({ recipients: result.rows }, 200, { total: result.total, page, pageSize: 25 });
}

async function campaignExportHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const rows = await q<{
    row_number: number;
    phone: string;
    status: string;
    wamid: string | null;
    error_code: string | null;
    error_message: string | null;
    updated_at: string;
  }>(
    "SELECT row_number, phone, status, wamid, error_code, error_message, updated_at FROM campaign_recipients WHERE campaign_id = $1 ORDER BY row_number",
    [ctx.params.id]
  );
  const csv = toCsv(
    ["row", "phone", "status", "wamid", "error_code", "error_message", "updated_at"],
    rows.rows.map((row) => [
      row.row_number,
      row.phone,
      row.status,
      row.wamid || "",
      row.error_code || "",
      row.error_message || "",
      row.updated_at,
    ])
  );
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="campaign-' + ctx.params.id.slice(0, 8) + '-report.csv"',
    },
  });
}

async function uploadImportHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  let form: FormData;
  try {
    form = await ctx.request.formData();
  } catch {
    throw new ApiError("Upload a multipart form with file and templateId.", 400, "INVALID_FORM");
  }
  const file = form.get("file");
  const templateId = String(form.get("templateId") || "");
  if (!(file instanceof File)) throw new ApiError("Choose an Excel or CSV file to upload.", 400, "FILE_REQUIRED");
  if (!templateId) throw new ApiError("Choose a template before uploading.", 400, "TEMPLATE_REQUIRED");
  const buffer = Buffer.from(await file.arrayBuffer());
  const summary = await createImportFromFile(buffer, file.name, templateId);
  return apiOk({ import: summary }, 201);
}

async function getImportHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ import: await getImportSummary(ctx.params.id) });
}

async function validateImportHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const mapping = ctx.body.mapping;
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
    throw new ApiError("Provide a column mapping.", 400, "MAPPING_REQUIRED");
  }
  return apiOk({ import: await validateImport(ctx.params.id, mapping as never) });
}

async function importExportHandler(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const rows = await q<{
    row_number: number;
    phone: string | null;
    status: string;
    error: string | null;
    raw: Record<string, string>;
  }>(
    "SELECT row_number, phone, status, error, raw FROM import_rows WHERE import_id = $1 AND status <> 'VALID' ORDER BY row_number",
    [ctx.params.id]
  );
  const csv = toCsv(
    ["row", "phone", "status", "error", "original_data"],
    rows.rows.map((row) => [
      row.row_number,
      row.phone || "",
      row.status,
      row.error || "",
      JSON.stringify(row.raw),
    ])
  );
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="import-errors-' + ctx.params.id.slice(0, 8) + '.csv"',
    },
  });
}

export const whatsappMarketingRoutes: ApiRouteDef[] = [
  { method: "GET", path: "whatsapp/templates", tag: "WhatsApp Templates", summary: "List templates and status counts", scope: "read", handler: listTemplatesHandler },
  { method: "POST", path: "whatsapp/templates", tag: "WhatsApp Templates", summary: "Create a template (optionally submit to Meta)", scope: "whatsapp:manage", handler: createTemplateHandler },
  { method: "GET", path: "whatsapp/templates/:id", tag: "WhatsApp Templates", summary: "Get a template and its review events", scope: "read", handler: getTemplateHandler },
  { method: "PATCH", path: "whatsapp/templates/:id", tag: "WhatsApp Templates", summary: "Update a draft template", scope: "whatsapp:manage", handler: patchTemplateHandler },
  { method: "DELETE", path: "whatsapp/templates/:id", tag: "WhatsApp Templates", summary: "Delete a draft template", scope: "whatsapp:manage", handler: deleteTemplateHandler },
  { method: "POST", path: "whatsapp/templates/:id/submit", tag: "WhatsApp Templates", summary: "Submit a draft template to Meta", scope: "whatsapp:manage", handler: submitTemplateHandler },
  { method: "POST", path: "whatsapp/templates/:id/duplicate", tag: "WhatsApp Templates", summary: "Duplicate a template into a new draft", scope: "whatsapp:manage", handler: duplicateTemplateHandler },
  { method: "POST", path: "whatsapp/templates/:id/test", tag: "WhatsApp Templates", summary: "Send an approved template to a test number", scope: "whatsapp:send", handler: testTemplateHandler },
  { method: "POST", path: "whatsapp/templates/sync", tag: "WhatsApp Templates", summary: "Sync template statuses from Meta", scope: "whatsapp:manage", handler: syncTemplatesHandler },
  { method: "GET", path: "whatsapp/campaigns", tag: "WhatsApp Campaigns", summary: "List WhatsApp campaigns", scope: "read", handler: listCampaignsHandler },
  { method: "POST", path: "whatsapp/campaigns", tag: "WhatsApp Campaigns", summary: "Create a campaign from an import or inline recipients", scope: "campaigns:write", handler: createCampaignHandler },
  { method: "GET", path: "whatsapp/campaigns/:id", tag: "WhatsApp Campaigns", summary: "Get campaign detail, stats and recipient page", scope: "read", handler: getCampaignHandler },
  { method: "POST", path: "whatsapp/campaigns/:id/action", tag: "WhatsApp Campaigns", summary: "Start, pause, resume or cancel a campaign", scope: "campaigns:write", handler: campaignActionHandler },
  { method: "GET", path: "whatsapp/campaigns/:id/recipients", tag: "WhatsApp Campaigns", summary: "List campaign recipients", scope: "read", handler: campaignRecipientsHandler },
  { method: "GET", path: "whatsapp/campaigns/:id/export", tag: "WhatsApp Campaigns", summary: "Export campaign recipient report as CSV", scope: "read", handler: campaignExportHandler },
  { method: "POST", path: "whatsapp/imports", tag: "WhatsApp Imports", summary: "Upload an Excel or CSV audience file", scope: "campaigns:write", handler: uploadImportHandler },
  { method: "GET", path: "whatsapp/imports/:id", tag: "WhatsApp Imports", summary: "Get import summary and preview", scope: "read", handler: getImportHandler },
  { method: "POST", path: "whatsapp/imports/:id/validate", tag: "WhatsApp Imports", summary: "Validate an import with a column mapping", scope: "campaigns:write", handler: validateImportHandler },
  { method: "GET", path: "whatsapp/imports/:id/export", tag: "WhatsApp Imports", summary: "Export invalid import rows as CSV", scope: "read", handler: importExportHandler },
];
