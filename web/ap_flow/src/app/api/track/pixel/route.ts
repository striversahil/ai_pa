import { NextResponse } from "next/server";
import { recordPublicTrackingEvent } from "@/lib/tracking-public";

export const dynamic = "force-dynamic";

// 1x1 transparent GIF.
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const slug = url.searchParams.get("slug") || "";
  if (slug) {
    const event = (url.searchParams.get("event") || "PAGE_VIEW").toUpperCase();
    try {
      await recordPublicTrackingEvent(
        {
          slug,
          event,
          sessionId: url.searchParams.get("sid") || url.searchParams.get("apf_sid") || undefined,
          url: url.searchParams.get("url") || request.headers.get("referer") || undefined,
          meta: {
            utm_source: url.searchParams.get("utm_source"),
            utm_medium: url.searchParams.get("utm_medium"),
            utm_campaign: url.searchParams.get("utm_campaign"),
            utm_content: url.searchParams.get("utm_content"),
            utm_term: url.searchParams.get("utm_term"),
            fbclid: url.searchParams.get("fbclid"),
          },
        },
        request.headers.get("user-agent")
      );
    } catch {
      // Pixels must always return an image even if tracking storage fails.
    }
  }
  return new NextResponse(new Uint8Array(PIXEL), {
    status: 200,
    headers: {
      "Content-Type": "image/gif",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
