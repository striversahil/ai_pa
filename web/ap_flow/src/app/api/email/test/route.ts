import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { sendTestEmail } from "@/lib/email-sender";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: { to?: string; subject?: string };
  try {
    body = (await request.json()) as { to?: string; subject?: string };
  } catch {
    return bad("Send the destination email as JSON.");
  }
  const to = String(body?.to || "").trim();
  if (!to) return bad("Enter a destination email.");
  try {
    const result = await sendTestEmail(to, String(body?.subject || "").trim() || undefined);
    return ok({ ok: true, messageId: result.messageId });
  } catch (error) {
    const object = (error || {}) as { code?: unknown; message?: unknown };
    const code = typeof object.code === "string" ? object.code : "";
    const message =
      error instanceof Error ? error.message : String(object.message || "Could not send the test email.");
    return bad(code ? message + " (" + code + ")" : message, 400);
  }
}
