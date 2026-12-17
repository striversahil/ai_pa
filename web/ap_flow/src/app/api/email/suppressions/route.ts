import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import {
  addEmailSuppression,
  listEmailSuppressions,
  removeEmailSuppression,
} from "@/lib/email-audience";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  return ok({ suppressions: await listEmailSuppressions() });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: { email?: string; reason?: string };
  try {
    body = (await request.json()) as { email?: string; reason?: string };
  } catch {
    return bad("Send the suppression as JSON.");
  }
  try {
    const suppression = await addEmailSuppression(
      String(body?.email || ""),
      String(body?.reason || "manual"),
      "manual"
    );
    return ok({ suppression }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not add the suppression.");
  }
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const email = new URL(request.url).searchParams.get("email") || "";
  if (!email) return bad("Email is required.");
  const removed = await removeEmailSuppression(email);
  if (!removed) return bad("Suppression not found.", 404);
  return ok({ ok: true });
}
