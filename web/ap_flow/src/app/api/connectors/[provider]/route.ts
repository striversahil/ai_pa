import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { isMarketplaceProvider, marketplaceInfo } from "@/lib/marketplace-catalog";
import { pullConnector } from "@/lib/marketplace-pull";
import { listMarketplaceConnectors, saveMarketplaceConnector, type ConnectorInput } from "@/lib/marketplaces";

export const dynamic = "force-dynamic";

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ provider: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { provider } = await params;
  if (!isMarketplaceProvider(provider)) return bad("Unknown marketplace provider.", 404);
  let body: ConnectorInput;
  try {
    body = (await request.json()) as ConnectorInput;
  } catch {
    return bad("Send connector settings as JSON.");
  }
  if (!body || typeof body !== "object") return bad("Send connector settings as JSON.");
  try {
    const connector = await saveMarketplaceConnector(provider, body, requestOrigin(request));
    return ok({ connector });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not save the connector.", 400);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ provider: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { provider } = await params;
  if (!isMarketplaceProvider(provider)) return bad("Unknown marketplace provider.", 404);
  const info = marketplaceInfo(provider);
  if (!info.pull) return bad(info.name + " does not support pull sync.", 400);
  try {
    const result = await pullConnector(provider, { manual: true });
    if (result.skipped) {
      return NextResponse.json(
        { error: result.reason || "Sync skipped.", retryAt: result.retryAt },
        { status: result.retryAt ? 429 : 409 }
      );
    }
    if (!result.ok) {
      return NextResponse.json(
        { error: result.reason || result.errors[0] || "Sync failed.", result },
        { status: 502 }
      );
    }
    const origin = requestOrigin(request);
    const connectors = await listMarketplaceConnectors(origin);
    const connector = connectors.find((item) => item.provider === provider) || null;
    return ok({ result, connector });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not sync the connector.", 502);
  }
}
