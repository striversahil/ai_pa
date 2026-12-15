import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { validateImport } from "@/lib/imports";
import type { ColumnMapping } from "@/lib/types";
import { bad, ok } from "@/lib/http";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    const body = (await request.json()) as { mapping?: ColumnMapping };
    if (!body.mapping) return bad("Provide a column mapping.");
    const summary = await validateImport(id, body.mapping);
    return ok({ import: summary });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not validate import.");
  }
}
