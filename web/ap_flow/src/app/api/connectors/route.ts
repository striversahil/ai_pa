import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { listMarketplaceConnectors } from "@/lib/marketplaces";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const connectors = await listMarketplaceConnectors(requestOrigin(request));
  return ok({ connectors });
}
