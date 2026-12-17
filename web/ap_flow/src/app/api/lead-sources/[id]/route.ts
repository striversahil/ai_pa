import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok, requestOrigin } from "@/lib/http";
import { deleteCustomSource, updateCustomSource } from "@/lib/lead-source-custom";
import type { LeadSourceInput } from "@/lib/lead-source-types";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  let body: LeadSourceInput;
  try {
    body = (await request.json()) as LeadSourceInput;
  } catch {
    return bad("Send the lead source changes as JSON.");
  }
  if (!body || typeof body !== "object") return bad("Send the lead source changes as JSON.");
  try {
    const source = await updateCustomSource(id, body, requestOrigin(request));
    return ok({ source });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not update the lead source.");
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    const result = await deleteCustomSource(id);
    return ok(result);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not remove the lead source.");
  }
}
