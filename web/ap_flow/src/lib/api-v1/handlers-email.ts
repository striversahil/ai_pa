import { NextResponse } from "next/server";
import { ApiError, apiOk } from "../api-http";
import { requestOrigin } from "../http";
import { addEmailAudienceContact, addEmailSuppression, listEmailAudience, listEmailSuppressions, removeEmailSuppression } from "../email-audience";
import {
  applyEmailCampaignAction,
  createEmailCampaign,
  queueTargetedEmail,
  deleteEmailCampaign,
  getEmailCampaign,
  getEmailSendStats,
  getEmailSentToday,
  listEmailCampaigns,
  listEmailEvents,
  listEmailRecipients,
  type CreateEmailCampaignInput,
  type EmailCampaignAction,
} from "../email-campaigns";
import { checkEmailDns } from "../email-dns";
import { getEmailConfig, getPublicEmailSettings } from "../email-settings";
import { sendTestEmail, triggerEmailProcessing } from "../email-sender";
import { computeWarmup } from "../email-utils";
import type { EmailDeliverabilityReport, EmailOverview } from "../email-types";
import { scheduleFromInline } from "../scheduler/service";
import type { ApiRouteDef } from "./types";

async function emailOverview(): Promise<NextResponse> {
  const [settings, stats, audience, sentToday, campaigns, suppressions, events] = await Promise.all([
    getPublicEmailSettings(),
    getEmailSendStats(),
    listEmailAudience(),
    getEmailSentToday(),
    listEmailCampaigns(100),
    listEmailSuppressions(),
    listEmailEvents(60),
  ]);
  const overview: EmailOverview = {
    settings,
    stats,
    audience: audience.stats,
    warmup: computeWarmup(settings, sentToday),
    campaigns,
    suppressions,
    events,
  };
  return apiOk({ overview });
}

async function listCampaigns(): Promise<NextResponse> {
  return apiOk({ campaigns: await listEmailCampaigns(100) });
}

async function createCampaign(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const campaign = await createEmailCampaign(ctx.body as unknown as CreateEmailCampaignInput);
  return apiOk({ campaign }, 201);
}

async function targeted(ctx: Parameters<ApiRouteDef['handler']>[0]): Promise<NextResponse> {
  if (typeof ctx.body.to !== 'string') throw new ApiError('One recipient required.',400,'INVALID_TARGET');
  const campaign = await queueTargetedEmail(ctx.body as unknown as CreateEmailCampaignInput, ctx.body.to);
  triggerEmailProcessing();
  return apiOk({ campaign }, 201);
}

async function getCampaign(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const campaign = await getEmailCampaign(ctx.params.id);
  if (!campaign) throw new ApiError("Email campaign not found.", 404, "NOT_FOUND");
  const recipients = await listEmailRecipients(campaign.id, 200);
  return apiOk({ campaign, recipients });
}

async function removeCampaign(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const removed = await deleteEmailCampaign(ctx.params.id);
  if (!removed) throw new ApiError("Email campaign not found.", 404, "NOT_FOUND");
  return apiOk({ ok: true });
}

async function campaignAction(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const action = String(ctx.body.action || "").trim().toLowerCase() as EmailCampaignAction;
  const allowed: EmailCampaignAction[] = ["start", "pause", "resume", "cancel"];
  if (!allowed.includes(action)) throw new ApiError("Action must be start, pause, resume or cancel.", 400, "INVALID_ACTION");
  const schedule = await scheduleFromInline(ctx.body, {
    kind: "email.campaign.action",
    targetId: ctx.params.id,
    payload: { action },
    name: ctx.body.scheduleName ? String(ctx.body.scheduleName) : undefined,
    createdBy: ctx.key?.id || null,
  });
  if (schedule) return apiOk({ schedule }, 201);
  const campaign = await applyEmailCampaignAction(ctx.params.id, action);
  if (action === "start" || action === "resume") triggerEmailProcessing();
  return apiOk({ campaign });
}

async function getAudience(): Promise<NextResponse> {
  return apiOk(await listEmailAudience());
}

async function addAudience(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const contact = await addEmailAudienceContact({
    name: typeof ctx.body.name === "string" ? ctx.body.name : undefined,
    email: String(ctx.body.email || ""),
    company: typeof ctx.body.company === "string" ? ctx.body.company : undefined,
  });
  return apiOk({ contact }, 201);
}

async function listSuppressions(): Promise<NextResponse> {
  return apiOk({ suppressions: await listEmailSuppressions() });
}

async function addSuppression(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const suppression = await addEmailSuppression(
    String(ctx.body.email || ""),
    String(ctx.body.reason || "manual"),
    "manual"
  );
  return apiOk({ suppression }, 201);
}

async function deleteSuppression(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const email = ctx.query.get("email") || String(ctx.body.email || "");
  if (!email) throw new ApiError("Email is required.", 400, "EMAIL_REQUIRED");
  const removed = await removeEmailSuppression(email);
  if (!removed) throw new ApiError("Suppression not found.", 404, "NOT_FOUND");
  return apiOk({ ok: true });
}

async function deliverability(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const config = await getEmailConfig();
  const origin = requestOrigin(ctx.request) || ctx.origin;
  const [sentToday, checks] = await Promise.all([
    getEmailSentToday(),
    config.domain ? checkEmailDns(config.domain, config.dkimSelector) : Promise.resolve([]),
  ]);
  const report: EmailDeliverabilityReport = {
    checkedAt: new Date().toISOString(),
    domain: config.domain,
    dkimSelector: config.dkimSelector,
    checks,
    warmup: computeWarmup(config, sentToday),
    webhookUrl: origin + "/api/email/webhook?secret=" + encodeURIComponent(config.webhookSecret || ""),
    activeSubscription: config.domain && config.fromEmail ? "configured" : "missing",
  };
  return apiOk({ deliverability: report });
}

async function testEmail(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const to = String(ctx.body.to || "").trim();
  if (!to) throw new ApiError("Enter a destination email.", 400, "EMAIL_REQUIRED");
  try {
    const result = await sendTestEmail(to, String(ctx.body.subject || "").trim() || undefined);
    return apiOk({ ok: true, messageId: result.messageId });
  } catch (error) {
    throw new ApiError(error instanceof Error ? error.message : "Could not send test email.", 400, "SEND_FAILED");
  }
}

export const emailRoutes: ApiRouteDef[] = [
  { method: "GET", path: "email", tag: "Email", summary: "Email marketing overview (settings, stats, audience, campaigns, events)", scope: "read", handler: emailOverview },
  { method: "GET", path: "email/campaigns", tag: "Email", summary: "List email campaigns", scope: "read", handler: listCampaigns },
  { method: "POST", path: "email/campaigns", tag: "Email", summary: "Create an email campaign draft", scope: "email:write", handler: createCampaign },
  { method: 'POST', path: 'email/targeted', tag: 'Email', summary: 'Queue one CRM recipient only', scope: 'email:write', handler: targeted },
  { method: "GET", path: "email/campaigns/:id", tag: "Email", summary: "Get an email campaign with recipients", scope: "read", handler: getCampaign },
  { method: "DELETE", path: "email/campaigns/:id", tag: "Email", summary: "Delete a draft email campaign", scope: "email:write", handler: removeCampaign },
  { method: "POST", path: "email/campaigns/:id/action", tag: "Email", summary: "Start, pause, resume or cancel an email campaign", scope: "email:write", handler: campaignAction },
  { method: "GET", path: "email/audience", tag: "Email", summary: "List the unified email audience", scope: "read", handler: getAudience },
  { method: "POST", path: "email/audience", tag: "Email", summary: "Add a contact to the email audience", scope: "email:write", handler: addAudience },
  { method: "GET", path: "email/suppressions", tag: "Email", summary: "List email suppressions", scope: "read", handler: listSuppressions },
  { method: "POST", path: "email/suppressions", tag: "Email", summary: "Add an email suppression", scope: "email:write", handler: addSuppression },
  { method: "DELETE", path: "email/suppressions", tag: "Email", summary: "Remove an email suppression", scope: "email:write", handler: deleteSuppression },
  { method: "GET", path: "email/deliverability", tag: "Email", summary: "SPF, DKIM, DMARC checks and warmup state", scope: "read", handler: deliverability },
  { method: "POST", path: "email/test", tag: "Email", summary: "Send a test email", scope: "email:write", handler: testEmail },
];
