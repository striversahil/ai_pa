import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { rotateCustomSourceSecret } from "@/lib/lead-source-custom";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    const source = await rotateCustomSourceSecret(id, requestOrigin(request));
    return ok({ source });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not rotate the webhook secret.");
  }
}
