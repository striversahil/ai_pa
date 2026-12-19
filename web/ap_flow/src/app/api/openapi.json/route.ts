import { NextResponse } from "next/server";
import { buildOpenApiSpec } from "@/lib/openapi";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(buildOpenApiSpec(), {
    headers: { "Cache-Control": "public, max-age=300" },
  });
}
