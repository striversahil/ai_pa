import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { bad, ok } from "@/lib/http";
import { processEmailWebhook } from "@/lib/email-events";
import { getEmailConfig } from "@/lib/email-settings";
import { normalizeWebhookEvent } from "@/lib/email-utils";

export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function providedSecret(request: Request): Promise<string> {
  const url = new URL(request.url);
  const query = url.searchParams.get("secret") || "";
  if (query) return query;
  const header = request.headers.get("x-apflow-secret") || "";
  if (header) return header;
  const auth = request.headers.get("authorization") || "";
  return auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
}

async function authorized(request: Request): Promise<boolean> {
  const config = await getEmailConfig();
  if (!config.webhookSecret) return false;
  return safeEqual(await providedSecret(request), config.webhookSecret);
}

export async function GET(request: Request): Promise<NextResponse> {
  if (!(await authorized(request))) return bad("Unauthorized", 401);
  return ok({ ok: true, endpoint: "email-webhook" });
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!(await authorized(request))) return bad("Unauthorized", 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return bad("Send email events as JSON.");
  }
  const rawEvents: unknown[] = Array.isArray(body)
    ? body
    : body && typeof body === "object" && Array.isArray((body as { events?: unknown }).events)
      ? ((body as { events: unknown[] }).events)
      : [body];
  const events = rawEvents
    .map((item) => normalizeWebhookEvent(item))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  if (events.length === 0) {
    return bad("No recognized email events. Supported types: bounce, complaint, unsubscribe, delivered.");
  }
  try {
    const result = await processEmailWebhook(events);
    return ok({ ok: true, ...result });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not record email events.");
  }
}
