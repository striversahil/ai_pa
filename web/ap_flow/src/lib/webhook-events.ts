import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { after } from "next/server";
import { execute, one, q } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";
import { WEBHOOK_EVENT_TYPES, type WebhookEventType } from "./webhook-event-types";

export { WEBHOOK_EVENT_TYPES };
export type { WebhookEventType };

export interface WebhookSubscriptionRecord {
  id: string;
  name: string;
  url: string;
  events: string[];
  channels: string[];
  enabled: boolean;
  last_success_at: string | null;
  last_failure_at: string | null;
  created_at: string;
  updated_at: string;
  secret?: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  subscription_id: string;
  event_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  status: string;
  attempts: number;
  response_status: number | null;
  response_body: string | null;
  next_attempt_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

const MAX_ATTEMPTS = 6;
const BACKOFF_SECONDS = [60, 300, 1800, 7200, 21600];

function publicSubscription(row: Record<string, unknown>): WebhookSubscriptionRecord {
  return {
    id: String(row.id),
    name: String(row.name),
    url: String(row.url),
    events: Array.isArray(row.events) ? (row.events as string[]) : [],
    channels: Array.isArray(row.channels) ? (row.channels as string[]) : [],
    enabled: Boolean(row.enabled),
    last_success_at: (row.last_success_at as string | null) || null,
    last_failure_at: (row.last_failure_at as string | null) || null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function publicDelivery(row: Record<string, unknown>): WebhookDeliveryRecord {
  return {
    id: String(row.id),
    subscription_id: String(row.subscription_id),
    event_id: String(row.event_id),
    event_type: String(row.event_type),
    payload: (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>,
    status: String(row.status),
    attempts: Number(row.attempts || 0),
    response_status: row.response_status === null || row.response_status === undefined ? null : Number(row.response_status),
    response_body: (row.response_body as string | null) || null,
    next_attempt_at: (row.next_attempt_at as string | null) || null,
    delivered_at: (row.delivered_at as string | null) || null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function cleanEvents(input: unknown): string[] {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(/[\s,]+/) : [];
  const values = list
    .map((item) => String(item).trim())
    .filter((item) => item === "*" || (WEBHOOK_EVENT_TYPES as readonly string[]).includes(item));
  return [...new Set(values)];
}

function cleanChannels(input: unknown): string[] {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(/[\s,]+/) : [];
  return [...new Set(list.map((item) => String(item).trim().toUpperCase()).filter(Boolean))];
}

function validUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function generateSecret(): string {
  return "whsec_" + randomBytes(24).toString("base64url");
}

export function signWebhookPayload(secret: string, body: string, timestamp = String(Math.floor(Date.now() / 1000))): string {
  const digest = createHmac("sha256", secret).update(timestamp + "." + body).digest("hex");
  return "sha256=" + digest;
}

export async function listWebhookSubscriptions(includeSecret = false): Promise<WebhookSubscriptionRecord[]> {
  const rows = await q("SELECT * FROM webhook_subscriptions ORDER BY created_at DESC");
  return rows.rows.map((row) => {
    const out = publicSubscription(row);
    if (includeSecret) out.secret = decryptSecret(row.secret_enc as string | null);
    return out;
  });
}

export async function getWebhookSubscription(id: string, includeSecret = false): Promise<WebhookSubscriptionRecord | null> {
  const row = await one("SELECT * FROM webhook_subscriptions WHERE id = $1", [id]);
  if (!row) return null;
  const out = publicSubscription(row);
  if (includeSecret) out.secret = decryptSecret(row.secret_enc as string | null);
  return out;
}

export async function createWebhookSubscription(input: Record<string, unknown>): Promise<{
  subscription: WebhookSubscriptionRecord;
  secret: string;
}> {
  const name = String(input.name || "").trim().slice(0, 120);
  const url = String(input.url || "").trim().slice(0, 1000);
  if (!name) throw new Error("Give the subscription a name.");
  if (!url || !validUrl(url)) throw new Error("Webhook URL must start with https:// or http://.");
  const events = cleanEvents(input.events);
  if (events.length === 0) throw new Error("Choose at least one event type or *.");
  const channels = cleanChannels(input.channels);
  const secret = generateSecret();
  const id = randomUUID();
  await execute(
    `INSERT INTO webhook_subscriptions (id, name, url, secret_enc, events, channels, enabled)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, name, url, encryptSecret(secret), JSON.stringify(events), JSON.stringify(channels), input.enabled === false ? 0 : 1]
  );
  const subscription = (await getWebhookSubscription(id)) as WebhookSubscriptionRecord;
  return { subscription, secret };
}

export async function updateWebhookSubscription(
  id: string,
  input: Record<string, unknown>
): Promise<WebhookSubscriptionRecord | null> {
  const current = await getWebhookSubscription(id);
  if (!current) return null;
  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (column: string, value: unknown) => {
    params.push(value);
    sets.push(column + " = $" + params.length);
  };
  if (input.name !== undefined) {
    const name = String(input.name || "").trim().slice(0, 120);
    if (!name) throw new Error("Give the subscription a name.");
    push("name", name);
  }
  if (input.url !== undefined) {
    const url = String(input.url || "").trim().slice(0, 1000);
    if (!url || !validUrl(url)) throw new Error("Webhook URL must start with https:// or http://.");
    push("url", url);
  }
  if (input.events !== undefined) {
    const events = cleanEvents(input.events);
    if (events.length === 0) throw new Error("Choose at least one event type or *.");
    push("events", JSON.stringify(events));
  }
  if (input.channels !== undefined) push("channels", JSON.stringify(cleanChannels(input.channels)));
  if (input.enabled !== undefined) push("enabled", input.enabled ? 1 : 0);
  if (sets.length === 0) return current;
  params.push(id);
  await execute(
    `UPDATE webhook_subscriptions SET ${sets.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = $${params.length}`,
    params
  );
  return getWebhookSubscription(id);
}

export async function deleteWebhookSubscription(id: string): Promise<boolean> {
  return (await execute("DELETE FROM webhook_subscriptions WHERE id = $1", [id])) > 0;
}

export async function rotateWebhookSecret(id: string): Promise<WebhookSubscriptionRecord | null> {
  const current = await getWebhookSubscription(id);
  if (!current) return null;
  const secret = generateSecret();
  await execute(
    "UPDATE webhook_subscriptions SET secret_enc = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1",
    [id, encryptSecret(secret)]
  );
  const subscription = await getWebhookSubscription(id);
  return subscription ? { ...subscription, secret } : null;
}

export async function listWebhookDeliveries(filters: {
  subscriptionId?: string | null;
  status?: string | null;
  limit?: number;
} = {}): Promise<WebhookDeliveryRecord[]> {
  const params: unknown[] = [];
  const clauses: string[] = [];
  if (filters.subscriptionId) {
    params.push(filters.subscriptionId);
    clauses.push("subscription_id = $" + params.length);
  }
  if (filters.status) {
    params.push(filters.status.toUpperCase());
    clauses.push("status = $" + params.length);
  }
  const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
  params.push(Math.max(1, Math.min(200, filters.limit || 100)));
  const rows = await q(
    "SELECT * FROM webhook_deliveries" + where + " ORDER BY created_at DESC LIMIT $" + params.length,
    params
  );
  return rows.rows.map(publicDelivery);
}

export async function getWebhookDelivery(id: string): Promise<WebhookDeliveryRecord | null> {
  const row = await one("SELECT * FROM webhook_deliveries WHERE id = $1", [id]);
  return row ? publicDelivery(row) : null;
}

export async function replayWebhookDelivery(id: string): Promise<WebhookDeliveryRecord | null> {
  const delivery = await getWebhookDelivery(id);
  if (!delivery) return null;
  await execute(
    `UPDATE webhook_deliveries
        SET status = 'PENDING', attempts = 0, next_attempt_at = NULL, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [id]
  );
  await deliverOne(id);
  return getWebhookDelivery(id);
}

export interface EmitOptions {
  channels?: string[];
}

/** Fan out a domain event to every enabled matching subscription. */
export async function emitWebhookEvent(
  type: WebhookEventType,
  data: Record<string, unknown>,
  options: EmitOptions = {}
): Promise<string | null> {
  try {
    const subscriptions = await listWebhookSubscriptions();
    const channels = (options.channels || []).map((item) => item.toUpperCase());
    const matching = subscriptions.filter((sub) => {
      if (!sub.enabled) return false;
      const wantsEvent = sub.events.includes("*") || sub.events.includes(type);
      if (!wantsEvent) return false;
      if (sub.channels.length === 0 || channels.length === 0) return true;
      return sub.channels.some((channel) => channels.includes(channel));
    });
    if (matching.length === 0) return null;
    const eventId = "evt_" + randomUUID().replace(/-/g, "");
    const payload = JSON.stringify({
      id: eventId,
      type,
      created_at: new Date().toISOString(),
      data,
    });
    for (const subscription of matching) {
      await execute(
        `INSERT INTO webhook_deliveries
           (id, subscription_id, event_id, event_type, payload, status)
         VALUES ($1,$2,$3,$4,$5,'PENDING')`,
        ["dlv_" + randomUUID().replace(/-/g, ""), subscription.id, eventId, type, payload]
      );
    }
    scheduleDelivery();
    return eventId;
  } catch (error) {
    console.error("[webhooks] emit failed", {
      type,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export function scheduleDelivery(): void {
  const work = async (): Promise<void> => {
    try {
      await deliverDueWebhooks();
    } catch (error) {
      console.error("[webhooks] immediate delivery failed", error);
    }
  };
  try {
    after(work);
  } catch {
    void work();
  }
}

async function attemptDelivery(delivery: WebhookDeliveryRecord): Promise<void> {
  const subscription = await getWebhookSubscription(delivery.subscription_id, true);
  if (!subscription) {
    await execute(
      "UPDATE webhook_deliveries SET status = 'FAILED', response_body = 'Subscription deleted', updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [delivery.id]
    );
    return;
  }
  if (!subscription.enabled) {
    await execute(
      "UPDATE webhook_deliveries SET status = 'FAILED', response_body = 'Subscription disabled', updated_at = CURRENT_TIMESTAMP WHERE id = $1",
      [delivery.id]
    );
    return;
  }
  const body = JSON.stringify(delivery.payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signWebhookPayload(subscription.secret || "", body, timestamp);
  const attempts = Number(delivery.attempts || 0) + 1;
  let responseStatus: number | null = null;
  let responseBody = "";
  let ok = false;
  try {
    const response = await fetch(subscription.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "ap-flow-webhooks/1.0",
        "x-apflow-event": delivery.event_type,
        "x-apflow-delivery": delivery.id,
        "x-apflow-event-id": delivery.event_id,
        "x-apflow-timestamp": timestamp,
        "x-apflow-signature": signature,
      },
      body,
      signal: AbortSignal.timeout(15000),
    });
    responseStatus = response.status;
    responseBody = (await response.text()).slice(0, 500);
    ok = response.status >= 200 && response.status < 300;
  } catch (error) {
    responseBody = error instanceof Error ? error.message : "Delivery request failed";
  }
  if (ok) {
    await execute(
      `UPDATE webhook_deliveries
          SET status = 'DELIVERED', attempts = $2, response_status = $3, response_body = $4,
              delivered_at = CURRENT_TIMESTAMP, next_attempt_at = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1`,
      [delivery.id, attempts, responseStatus, responseBody]
    );
    await execute(
      "UPDATE webhook_subscriptions SET last_success_at = CURRENT_TIMESTAMP WHERE id = $1",
      [delivery.subscription_id]
    );
    return;
  }
  const exhausted = attempts >= MAX_ATTEMPTS;
  const delay = BACKOFF_SECONDS[Math.min(BACKOFF_SECONDS.length - 1, attempts - 1)] || 60;
  const nextAttempt = new Date(Date.now() + delay * 1000).toISOString();
  await execute(
    `UPDATE webhook_deliveries
        SET status = $2, attempts = $3, response_status = $4, response_body = $5,
            next_attempt_at = $6, updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [delivery.id, exhausted ? "FAILED" : "PENDING", attempts, responseStatus, responseBody, exhausted ? null : nextAttempt]
  );
  await execute(
    "UPDATE webhook_subscriptions SET last_failure_at = CURRENT_TIMESTAMP WHERE id = $1",
    [delivery.subscription_id]
  );
}

async function deliverOne(id: string): Promise<void> {
  const delivery = await getWebhookDelivery(id);
  if (!delivery) return;
  await attemptDelivery(delivery);
}

export async function deliverDueWebhooks(limit = 25): Promise<{ processed: number; delivered: number; failed: number }> {
  const nowIso = new Date().toISOString();
  const due = await q(
    `SELECT * FROM webhook_deliveries
      WHERE status = 'PENDING' AND attempts < ${MAX_ATTEMPTS}
        AND (next_attempt_at IS NULL OR next_attempt_at <= $1)
      ORDER BY COALESCE(next_attempt_at, created_at) ASC
      LIMIT $2`,
    [nowIso, limit]
  );
  let delivered = 0;
  let failed = 0;
  for (const row of due.rows) {
    const delivery = publicDelivery(row);
    await attemptDelivery(delivery);
    const updated = await getWebhookDelivery(delivery.id);
    if (updated?.status === "DELIVERED") delivered += 1;
    else if (updated?.status === "FAILED") failed += 1;
  }
  return { processed: due.rows.length, delivered, failed };
}

export async function sendTestWebhook(subscriptionId: string): Promise<WebhookDeliveryRecord | null> {
  const subscription = await getWebhookSubscription(subscriptionId);
  if (!subscription) return null;
  const eventId = "evt_" + randomUUID().replace(/-/g, "");
  const payload = JSON.stringify({
    id: eventId,
    type: "test",
    created_at: new Date().toISOString(),
    data: { message: "This is a test event from ap_flow.", subscription_id: subscription.id },
  });
  const deliveryId = "dlv_" + randomUUID().replace(/-/g, "");
  await execute(
    `INSERT INTO webhook_deliveries
       (id, subscription_id, event_id, event_type, payload, status)
     VALUES ($1,$2,$3,'test',$4,'PENDING')`,
    [deliveryId, subscription.id, eventId, payload]
  );
  await deliverOne(deliveryId);
  return getWebhookDelivery(deliveryId);
}
