import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { markConversationRead } from "@/lib/inbox";
import { bad, ok } from "@/lib/http";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const conversation = await markConversationRead(id);
  if (!conversation) return bad("Conversation not found.", 404);
  return ok({ conversation });
}
