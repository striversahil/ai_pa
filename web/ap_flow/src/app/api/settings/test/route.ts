import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getMetaSettings } from "@/lib/settings";
import { testConnection } from "@/lib/meta";
import { bad, ok } from "@/lib/http";

export async function POST(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const config = await getMetaSettings();
    const connection = await testConnection(config);
    return ok({ connection });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Connection test failed.", 400);
  }
}
