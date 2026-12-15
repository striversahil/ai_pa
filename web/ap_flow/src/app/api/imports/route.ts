import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createImportFromFile } from "@/lib/imports";
import { bad, ok } from "@/lib/http";

export const maxDuration = 60;

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const form = await request.formData();
    const file = form.get("file");
    const templateId = String(form.get("templateId") || "");
    if (!(file instanceof File)) return bad("Choose an Excel or CSV file to upload.");
    if (!templateId) return bad("Choose a template before uploading.");
    const buffer = Buffer.from(await file.arrayBuffer());
    const summary = await createImportFromFile(buffer, file.name, templateId);
    return ok({ import: summary }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not read the uploaded file.");
  }
}
