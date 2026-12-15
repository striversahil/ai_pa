import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getImportSummary } from "@/lib/imports";
import { bad, ok } from "@/lib/http";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    const summary = await getImportSummary(id);
    return ok({ import: summary });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Import not found.", 404);
  }
}
