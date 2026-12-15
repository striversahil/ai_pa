import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getTemplate, getTemplateEvents, updateTemplate } from "@/lib/templates";
import { parseTemplateBody } from "@/lib/api";
import { q } from "@/lib/db";
import { bad, ok } from "@/lib/http";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const template = await getTemplate(id);
  if (!template) return bad("Template not found.", 404);
  const events = await getTemplateEvents(id);
  return ok({ template, events });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const template = await updateTemplate(id, parseTemplateBody(body));
    return ok({ template });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not update template.");
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const { id } = await params;
  const template = await getTemplate(id);
  if (!template) return bad("Template not found.", 404);
  if (template.status !== "DRAFT") return bad("Only drafts can be deleted.", 400);
  await q("DELETE FROM templates WHERE id = $1", [id]);
  return ok({ ok: true });
}
