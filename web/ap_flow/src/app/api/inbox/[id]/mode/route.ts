import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { setConversationMode } from "@/lib/inbox";
import { bad, ok } from "@/lib/http";
import type { ConversationMode } from "@/lib/types";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  let body: { mode?: string };
  try {
    body = (await request.json()) as { mode?: string };
  } catch {
    return bad("Choose a conversation mode.");
  }
  const mode = String(body.mode || "").toUpperCase() as ConversationMode;
  if (mode !== "AUTO" && mode !== "HUMAN") return bad("Mode must be AUTO or HUMAN.");
  const conversation = await setConversationMode(id, mode);
  if (!conversation) return bad("Conversation not found.", 404);
  return ok({ conversation });
}
