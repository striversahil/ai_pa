import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getMetaAdsSettings, getMetaSettings } from "@/lib/settings";
import { testAdsConnection } from "@/lib/meta-ads-api";
import { testConnection } from "@/lib/meta";
import { bad, ok } from "@/lib/http";

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let scope = "whatsapp";
  try {
    const body = (await request.json()) as { scope?: string };
    if (body?.scope === "ads") scope = "ads";
  } catch {
    // No body: test the WhatsApp connection.
  }
  try {
    if (scope === "ads") {
      const connection = await testAdsConnection(await getMetaAdsSettings());
      return ok({ connection });
    }
    const config = await getMetaSettings();
    const connection = await testConnection(config);
    return ok({ connection });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Connection test failed.", 400);
  }
}
