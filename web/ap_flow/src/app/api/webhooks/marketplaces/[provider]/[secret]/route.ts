import { NextResponse } from "next/server";
import { bad, ok } from "@/lib/http";
import { isMarketplaceProvider } from "@/lib/marketplace-catalog";
import {
  authenticateMarketplacePush,
  ingestMarketplacePush,
  recordPushFailure,
  recordPushSuccess,
} from "@/lib/marketplace-push";

export const dynamic = "force-dynamic";

function readPayload(text: string): unknown {
  if (!text.trim()) throw new Error("Webhook body is empty.");
  try {
    return JSON.parse(text);
  } catch {
    // Fall through to form-encoded payloads.
  }
  const params = new URLSearchParams(text);
  const object: Record<string, unknown> = {};
  for (const [key, value] of params) object[key] = value;
  if (Object.keys(object).length === 0) throw new Error("Webhook body must be JSON or form-encoded.");
  return object;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ provider: string; secret: string }> }
): Promise<NextResponse> {
  const { provider: rawProvider, secret } = await params;
  if (!isMarketplaceProvider(rawProvider)) return bad("Unknown marketplace provider.", 404);
  const provider = rawProvider;

  const auth = await authenticateMarketplacePush(provider, secret, request);
  if (!auth.ok) return bad(auth.error, auth.status);

  let payload: unknown;
  try {
    payload = readPayload(await request.text());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid webhook body.";
    await recordPushFailure(provider, message);
    return bad(message, 400);
  }

  try {
    const summary = await ingestMarketplacePush(provider, payload);
    const warning =
      summary.errors.length > 0
        ? `${summary.errors.length} lead(s) skipped: ${summary.errors.slice(0, 2).join("; ")}`
        : null;
    await recordPushSuccess(provider, warning);
    return ok({ ok: true, provider, ...summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not ingest the webhook.";
    await recordPushFailure(provider, message);
    return bad(message, 400);
  }
}

export async function GET(): Promise<NextResponse> {
  return bad("Use POST with the full webhook URL from Marketplaces.", 405);
}
