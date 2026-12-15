import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { syncTemplates } from "@/lib/templates";
import { bad, ok } from "@/lib/http";

export async function POST(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const result = await syncTemplates();
    return ok(result);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not sync templates.");
  }
}
