import { NextResponse } from "next/server";
import { buildTrackingScript } from "@/lib/tracking-script";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const slug = new URL(request.url).searchParams.get("slug") || "";
  const script = buildTrackingScript(slug);
  return new NextResponse(script, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
