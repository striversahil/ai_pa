import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getInboxCounts, listConversations, openConversationForPhone } from "@/lib/inbox";
import { normalizePhone } from "@/lib/phone";
import { getSendingSettings } from "@/lib/settings";
import { bad, ok } from "@/lib/http";
import type { InboxFilter } from "@/lib/types";

const FILTERS = new Set(["all", "unread", "open", "needs_template"]);

function parseFilter(value: string | null): InboxFilter {
  const filter = String(value || "all");
  return FILTERS.has(filter) ? (filter as InboxFilter) : "all";
}

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const url = new URL(request.url);
  const filter = parseFilter(url.searchParams.get("filter"));
  const search = url.searchParams.get("q") || "";
  const [conversations, counts] = await Promise.all([
    listConversations(filter, search),
    getInboxCounts(),
  ]);
  return ok({ conversations, counts });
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
