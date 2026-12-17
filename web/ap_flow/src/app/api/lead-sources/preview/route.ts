import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { normalizeLeadSourceMapping, previewCustomPayload } from "@/lib/lead-source-utils";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: { payload?: unknown; mapping?: unknown };
  try {
    body = (await request.json()) as { payload?: unknown; mapping?: unknown };
  } catch {
    return bad("Send a sample payload as JSON.");
  }
  if (!body || typeof body !== "object") return bad("Send a sample payload as JSON.");
  const preview = previewCustomPayload(body.payload, normalizeLeadSourceMapping(body.mapping));
  return ok({ preview });
}
