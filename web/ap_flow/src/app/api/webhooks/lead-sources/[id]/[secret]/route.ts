import { NextResponse } from "next/server";
import { bad, ok } from "@/lib/http";
import {
  authenticateCustomPush,
  customSourceConfig,
  ingestCustomPush,
  recordCustomPushFailure,
  recordCustomPushSuccess,
} from "@/lib/lead-source-custom";

export const dynamic = "force-dynamic";

function readPayload(text: string): unknown {
  if (!text.trim()) throw new Error("Webhook body is empty.");
  try {
    return JSON.parse(text);
  } catch {
    // Fall through to form-encoded payloads.
  }
  const params = new URLSearchParams(text);
  if (params.toString() === "") throw new Error("Webhook body must be JSON or form-encoded.");
  const object: Record<string, unknown> = {};
  for (const [key, value] of params) object[key] = value;
  return object;
}

function corsHeaders(request: Request, cors: boolean): Record<string, string> {
  if (!cors) return {};
  return {
    "access-control-allow-origin": request.headers.get("origin") || "*",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-apflow-secret, authorization",
    "access-control-max-age": "600",
  };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; secret: string }> }
): Promise<NextResponse> {
  const { id, secret } = await params;
  const auth = await authenticateCustomPush(id, secret, request);
  const headers = corsHeaders(request, Boolean(auth.config?.cors));
  if (!auth.ok || !auth.source) {
    return bad(auth.error || "Unauthorized", auth.status, {}, headers);
  }
  let payload: unknown;
  try {
    payload = readPayload(await request.text());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid webhook body.";
    await recordCustomPushFailure(id, message);
    return bad(message, 400, {}, headers);
  }
  try {
    const summary = await ingestCustomPush(auth.source, payload);
    const warning = summary.errors.length > 0 ? summary.errors.slice(0, 2).join("; ") : null;
    await recordCustomPushSuccess(id, warning);
    return ok({ ok: true, source: id, ...summary }, 200, headers);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not ingest the webhook.";
    await recordCustomPushFailure(id, message);
    return bad(message, 400, {}, headers);
  }
}

export async function OPTIONS(
  request: Request,
  { params }: { params: Promise<{ id: string; secret: string }> }
): Promise<NextResponse> {
  const { id, secret } = await params;
  const auth = await authenticateCustomPush(id, secret, request);
  if (!auth.ok || !auth.config?.cors) {
    return new NextResponse(null, { status: 204 });
  }
  return new NextResponse(null, { status: 204, headers: corsHeaders(request, true) });
}

export async function GET(): Promise<NextResponse> {
  return bad("Use POST with the full webhook URL from Lead Sources.", 405);
}
