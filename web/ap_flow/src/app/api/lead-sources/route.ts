import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { createCustomSource, listPublicLeadSources } from "@/lib/lead-source-custom";
import type { LeadSourceInput } from "@/lib/lead-source-types";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  return ok({ sources: await listPublicLeadSources(requestOrigin(request)) });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: LeadSourceInput;
  try {
    body = (await request.json()) as LeadSourceInput;
  } catch {
    return bad("Send the lead source as JSON.");
  }
  if (!body || typeof body !== "object") return bad("Send the lead source as JSON.");
  try {
    const source = await createCustomSource(body, requestOrigin(request));
    return ok({ source }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not create the lead source.");
  }
}
