import { NextResponse } from "next/server";
import { handleTrackingClick } from "@/lib/tracking";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await params;
  let result: { url: string } | null = null;
  try {
    result = await handleTrackingClick(slug, request);
  } catch (error) {
    console.error("Tracking redirect failed", {
      slug,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  if (!result) {
    return new NextResponse("Tracking link not found or disabled.", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return new NextResponse(null, {
    status: 302,
    headers: { Location: result.url, "Cache-Control": "no-store" },
  });
}
