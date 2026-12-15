import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getInboxCounts } from "@/lib/inbox";
import { bad, ok } from "@/lib/http";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  return ok(await getInboxCounts());
}
