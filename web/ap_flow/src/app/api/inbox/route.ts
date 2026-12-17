import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getInboxCounts, listConversations, openConversationForPhone } from "@/lib/inbox";
import { listLeadSources, listUsers } from "@/lib/lead-sources";
import { parseInboxQuery } from "@/lib/lead-utils";
import { normalizePhone } from "@/lib/phone";
import { getSendingSettings } from "@/lib/settings";
import { bad, ok } from "@/lib/http";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const url = new URL(request.url);
  const query = parseInboxQuery(url.searchParams);
  const [conversations, counts, sources, users] = await Promise.all([
    listConversations(query),
    getInboxCounts(),
    listLeadSources(),
    listUsers(),
  ]);
  return ok({ conversations, counts, sources, users });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);

  let body: { phone?: string; name?: string };
  try {
    body = (await request.json()) as { phone?: string; name?: string };
  } catch {
    return bad("Enter a phone number to start a chat.");
  }

  const phone = String(body.phone || "").trim();
  if (!phone) return bad("Enter a phone number to start a chat.");
  const name = String(body.name || "").trim().slice(0, 80) || null;
  const sending = await getSendingSettings();
  const normalized = normalizePhone(phone, sending.defaultCountry);
  if (!normalized) {
    return bad("That number is not valid. Include the country code, for example +91 98765 43210.");
  }

  try {
    const { conversation, created } = await openConversationForPhone(normalized, name);
    return ok({ conversation, created }, created ? 201 : 200);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not open that conversation.", 500);
  }
}
