import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { duplicateTemplate } from "@/lib/templates";
import { bad, ok } from "@/lib/http";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    const template = await duplicateTemplate(id);
    return ok({ template }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not duplicate template.");
  }
}
