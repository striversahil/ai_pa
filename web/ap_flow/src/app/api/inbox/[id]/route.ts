import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getConversation, listMessages, renameConversation } from "@/lib/inbox";
import { getLeadDetail } from "@/lib/leads";
import { bad, ok } from "@/lib/http";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const conversation = await getConversation(id);
  if (!conversation) return bad("Conversation not found.", 404);
  const before = new URL(request.url).searchParams.get("before");
  const [messages, lead] = await Promise.all([
    listMessages(id, before),
    conversation.lead_id ? getLeadDetail(conversation.lead_id) : Promise.resolve(null),
  ]);
  return ok({ conversation, messages, lead });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const conversation = await getConversation(id);
  if (!conversation) return bad("Conversation not found.", 404);

  let body: { name?: string };
  try {
    body = (await request.json()) as { name?: string };
  } catch {
    return bad("Add a contact name.");
  }
  const name = String(body.name || "").trim().slice(0, 80);
  if (!name) return bad("Add a contact name.");
  const updated = await renameConversation(id, name);
  if (!updated) return bad("Conversation not found.", 404);
  return ok({ conversation: updated });
}
