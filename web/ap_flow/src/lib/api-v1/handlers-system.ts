import { NextResponse } from "next/server";
import { apiError, apiOk } from "../api-http";
import { createApiKey, listApiKeys, revokeApiKey } from "../api-keys";
import { q } from "../db";
import { getDashboardData } from "../dashboard";
import { getMarketingOverview } from "../marketing-overview";
import { getPublicSettings, saveMetaAdsSettings, saveMetaSettings, saveSendingSettings } from "../settings";
import type { MetaAdsInput } from "../settings";
import { saveEmailSettings } from "../email-settings";
import type { EmailSettingsInput } from "../email-types";
import {
  createWebhookSubscription,
  deleteWebhookSubscription,
  getWebhookDelivery,
  getWebhookSubscription,
  listWebhookDeliveries,
  listWebhookSubscriptions,
  replayWebhookDelivery,
  rotateWebhookSecret,
  sendTestWebhook,
  updateWebhookSubscription,
  WEBHOOK_EVENT_TYPES,
} from "../webhook-events";
import type { ApiRouteDef } from "./types";

async function health(): Promise<NextResponse> {
  try {
    await q("SELECT 1");
    return apiOk({ status: "ok", database: "up", version: "0.2.0" });
  } catch (error) {
    return apiError(
      error instanceof Error ? error.message : "Database unavailable",
      500,
      "DATABASE_DOWN"
    );
  }
}

async function me(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  return apiOk({ api_key: ctx.key });
}

async function getSettings(): Promise<NextResponse> {
  return apiOk({ settings: await getPublicSettings() });
}

async function putSettings(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const body = ctx.body;
  const meta = body.meta as Record<string, unknown> | undefined;
  const metaAds = body.metaAds as MetaAdsInput | undefined;
  const email = body.email as EmailSettingsInput | undefined;
  const sending = body.sending as { defaultCountry?: string; maxRate?: number } | undefined;
  if (meta) {
    await saveMetaSettings({
      wabaId: typeof meta.wabaId === "string" ? meta.wabaId.trim() : undefined,
      phoneNumberId: typeof meta.phoneNumberId === "string" ? meta.phoneNumberId.trim() : undefined,
      appId: typeof meta.appId === "string" ? meta.appId.trim() : undefined,
      graphVersion: typeof meta.graphVersion === "string" ? meta.graphVersion.trim() : undefined,
      verifyToken: typeof meta.verifyToken === "string" ? meta.verifyToken.trim() : undefined,
      accessToken: typeof meta.accessToken === "string" ? meta.accessToken : undefined,
      appSecret: typeof meta.appSecret === "string" ? meta.appSecret : undefined,
      clearToken: Boolean(meta.clearToken),
    });
  }
  if (metaAds) await saveMetaAdsSettings(metaAds);
  if (email) await saveEmailSettings(email);
  if (sending) await saveSendingSettings({ defaultCountry: sending.defaultCountry, maxRate: sending.maxRate });
  return apiOk({ settings: await getPublicSettings() });
}

async function getOverview(): Promise<NextResponse> {
  return apiOk(await getMarketingOverview());
}

async function getDashboard(): Promise<NextResponse> {
  return apiOk(await getDashboardData());
}

async function listKeys(): Promise<NextResponse> {
  return apiOk({ api_keys: await listApiKeys() });
}

async function createKey(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  try {
    const result = await createApiKey({ name: ctx.body.name, scopes: ctx.body.scopes });
    return apiOk(result, 201);
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "Could not create API key.", 400, "INVALID_API_KEY");
  }
}

async function removeKey(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const key = await revokeApiKey(ctx.params.id);
  if (!key) return apiError("API key not found.", 404, "NOT_FOUND");
  return apiOk({ api_key: key });
}

async function listSubscriptions(): Promise<NextResponse> {
  return apiOk({ subscriptions: await listWebhookSubscriptions() });
}

async function createSubscription(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  try {
    const result = await createWebhookSubscription(ctx.body);
    return apiOk(result, 201);
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "Could not create subscription.", 400, "INVALID_SUBSCRIPTION");
  }
}

async function getSubscription(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const subscription = await getWebhookSubscription(ctx.params.id);
  if (!subscription) return apiError("Subscription not found.", 404, "NOT_FOUND");
  return apiOk({ subscription });
}

async function patchSubscription(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  try {
    const subscription = await updateWebhookSubscription(ctx.params.id, ctx.body);
    if (!subscription) return apiError("Subscription not found.", 404, "NOT_FOUND");
    return apiOk({ subscription });
  } catch (error) {
    return apiError(error instanceof Error ? error.message : "Could not update subscription.", 400, "INVALID_SUBSCRIPTION");
  }
}

async function removeSubscription(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const removed = await deleteWebhookSubscription(ctx.params.id);
  if (!removed) return apiError("Subscription not found.", 404, "NOT_FOUND");
  return apiOk({ removed: true });
}

async function rotateSubscription(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const subscription = await rotateWebhookSecret(ctx.params.id);
  if (!subscription) return apiError("Subscription not found.", 404, "NOT_FOUND");
  return apiOk({ subscription, secret: subscription.secret });
}

async function testSubscription(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const delivery = await sendTestWebhook(ctx.params.id);
  if (!delivery) return apiError("Subscription not found.", 404, "NOT_FOUND");
  return apiOk({ delivery });
}

async function listDeliveries(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const limit = Number(ctx.query.get("limit") || 100);
  return apiOk({
    deliveries: await listWebhookDeliveries({
      subscriptionId: ctx.query.get("subscriptionId"),
      status: ctx.query.get("status"),
      limit: Number.isFinite(limit) ? limit : 100,
    }),
  });
}

async function getDelivery(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const delivery = await getWebhookDelivery(ctx.params.id);
  if (!delivery) return apiError("Delivery not found.", 404, "NOT_FOUND");
  return apiOk({ delivery });
}

async function replayDelivery(ctx: Parameters<ApiRouteDef["handler"]>[0]): Promise<NextResponse> {
  const delivery = await replayWebhookDelivery(ctx.params.id);
  if (!delivery) return apiError("Delivery not found.", 404, "NOT_FOUND");
  return apiOk({ delivery });
}

async function eventCatalog(): Promise<NextResponse> {
  return apiOk({ events: WEBHOOK_EVENT_TYPES });
}

export const systemRoutes: ApiRouteDef[] = [
  { method: "GET", path: "health", tag: "System", summary: "Health check", scope: "public", handler: health },
  { method: "GET", path: "me", tag: "System", summary: "Current API key identity and scopes", scope: "read", handler: me },
  { method: "GET", path: "settings", tag: "System", summary: "Read workspace settings (secrets masked)", scope: "read", handler: getSettings },
  { method: "PUT", path: "settings", tag: "System", summary: "Update WhatsApp, Meta Ads, Email and sending settings", scope: "admin", handler: putSettings },
  { method: "GET", path: "overview", tag: "System", summary: "Marketing overview across all channels", scope: "read", handler: getOverview },
  { method: "GET", path: "dashboard", tag: "System", summary: "WhatsApp dashboard metrics and recent campaigns", scope: "read", handler: getDashboard },
  { method: "GET", path: "api-keys", tag: "API Keys", summary: "List API keys", scope: "admin", handler: listKeys },
  { method: "POST", path: "api-keys", tag: "API Keys", summary: "Create an API key (secret returned once)", scope: "admin", handler: createKey },
  { method: "DELETE", path: "api-keys/:id", tag: "API Keys", summary: "Revoke an API key", scope: "admin", handler: removeKey },
  { method: "GET", path: "webhooks/events", tag: "Webhooks", summary: "List supported webhook event types", scope: "webhooks:manage", handler: eventCatalog },
  { method: "GET", path: "webhooks/subscriptions", tag: "Webhooks", summary: "List webhook subscriptions", scope: "webhooks:manage", handler: listSubscriptions },
  { method: "POST", path: "webhooks/subscriptions", tag: "Webhooks", summary: "Create a webhook subscription", scope: "webhooks:manage", handler: createSubscription },
  { method: "GET", path: "webhooks/subscriptions/:id", tag: "Webhooks", summary: "Get a webhook subscription", scope: "webhooks:manage", handler: getSubscription },
  { method: "PATCH", path: "webhooks/subscriptions/:id", tag: "Webhooks", summary: "Update a webhook subscription", scope: "webhooks:manage", handler: patchSubscription },
  { method: "DELETE", path: "webhooks/subscriptions/:id", tag: "Webhooks", summary: "Delete a webhook subscription", scope: "webhooks:manage", handler: removeSubscription },
  { method: "POST", path: "webhooks/subscriptions/:id/rotate", tag: "Webhooks", summary: "Rotate signing secret", scope: "webhooks:manage", handler: rotateSubscription },
  { method: "POST", path: "webhooks/subscriptions/:id/test", tag: "Webhooks", summary: "Send a test webhook delivery", scope: "webhooks:manage", handler: testSubscription },
  { method: "GET", path: "webhooks/deliveries", tag: "Webhooks", summary: "List webhook deliveries", scope: "webhooks:manage", handler: listDeliveries },
  { method: "GET", path: "webhooks/deliveries/:id", tag: "Webhooks", summary: "Get a webhook delivery", scope: "webhooks:manage", handler: getDelivery },
  { method: "POST", path: "webhooks/deliveries/:id/replay", tag: "Webhooks", summary: "Replay a webhook delivery", scope: "webhooks:manage", handler: replayDelivery },
];
