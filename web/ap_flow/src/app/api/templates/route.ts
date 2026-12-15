import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createTemplate, getTemplateCounts, listTemplates } from "@/lib/templates";
import { parseTemplateBody } from "@/lib/api";
import { bad, ok } from "@/lib/http";

export async function GET(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const status = new URL(request.url).searchParams.get("status") || "ALL";
  const [templates, counts] = await Promise.all([listTemplates(status), getTemplateCounts()]);
  return ok({ templates, counts });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const template = await createTemplate(parseTemplateBody(body), body.submit !== false);
    return ok({ template }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not create template.");
  }
}
