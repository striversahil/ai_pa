import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createApiKey, listApiKeys } from "@/lib/api-keys";
import { bad, ok } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  return ok({ api_keys: await listApiKeys() });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: { name?: string; scopes?: string[] };
  try {
    body = (await request.json()) as { name?: string; scopes?: string[] };
  } catch {
    return bad("Send the API key details as JSON.");
  }
  try {
    const result = await createApiKey({ name: body.name, scopes: body.scopes });
    return ok(result, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not create API key.");
  }
}
