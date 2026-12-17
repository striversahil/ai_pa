import { NextResponse } from "next/server";
import { recordPublicTrackingEvent, type PublicTrackInput } from "@/lib/tracking-public";

export const dynamic = "force-dynamic";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(data: unknown, status: number): NextResponse {
  const response = NextResponse.json(data, { status });
  for (const [key, value] of Object.entries(CORS_HEADERS)) response.headers.set(key, value);
  return response;
}

export async function OPTIONS(): Promise<NextResponse> {
  const response = new NextResponse(null, { status: 204 });
  for (const [key, value] of Object.entries(CORS_HEADERS)) response.headers.set(key, value);
  return response;
}

export async function POST(request: Request): Promise<NextResponse> {
  let body: PublicTrackInput;
  try {
    const text = await request.text();
    body = (text ? JSON.parse(text) : {}) as PublicTrackInput;
  } catch {
    return json({ ok: false, error: "Send tracking data as JSON." }, 400);
  }
  if (!body || typeof body !== "object") {
    return json({ ok: false, error: "Send tracking data as JSON." }, 400);
  }
  try {
    const result = await recordPublicTrackingEvent(body, request.headers.get("user-agent"));
    const status = result.status;
    return json(
      {
        ok: result.ok,
        ...(result.error ? { error: result.error } : {}),
        ...(result.eventId ? { eventId: result.eventId } : {}),
        ...(result.leadId ? { leadId: result.leadId, created: Boolean(result.created) } : {}),
        ...(result.leadError ? { leadError: result.leadError } : {}),
      },
      status
    );
  } catch (error) {
    console.error("Public tracking event failed", {
      slug: typeof body.slug === "string" ? body.slug : "",
      error: error instanceof Error ? error.message : String(error),
    });
    return json({ ok: false, error: "Could not record the tracking event." }, 500);
  }
}
