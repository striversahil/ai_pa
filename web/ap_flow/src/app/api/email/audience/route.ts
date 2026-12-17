import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { addEmailAudienceContact, listEmailAudience } from "@/lib/email-audience";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const audience = await listEmailAudience();
  return ok(audience);
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: { name?: string; email?: string; company?: string };
  try {
    body = (await request.json()) as { name?: string; email?: string; company?: string };
  } catch {
    return bad("Send the contact as JSON.");
  }
  if (!body || typeof body !== "object") return bad("Send the contact as JSON.");
  try {
    const contact = await addEmailAudienceContact({
      name: body.name,
      email: String(body.email || ""),
      company: body.company,
    });
    return ok({ contact }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not add the email contact.");
  }
}
