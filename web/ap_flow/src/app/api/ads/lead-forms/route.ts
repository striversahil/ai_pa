import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { bad, ok } from "@/lib/http";
import { getMetaAdsSettings } from "@/lib/settings";
import { createMetaLeadForm, fetchMetaLeadForms } from "@/lib/meta-ads-api";

export const dynamic = "force-dynamic";

function errorStatus(error: unknown): number {
  const status = (error as { httpStatus?: number } | null)?.httpStatus;
  return typeof status === "number" && status >= 400 && status < 600 ? status : 502;
}

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const config = await getMetaAdsSettings();
    const forms = await fetchMetaLeadForms(config);
    return ok({ forms });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load Meta lead forms.";
    return bad(message, errorStatus(error));
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  let body: { name?: unknown; customQuestion?: unknown; privacyPolicyUrl?: unknown };
  try {
    body = (await request.json()) as { name?: unknown; customQuestion?: unknown; privacyPolicyUrl?: unknown };
  } catch {
    return bad("Send lead form details as JSON.");
  }
  try {
    const config = await getMetaAdsSettings();
    const form = await createMetaLeadForm(config, {
      name: String(body.name || ""),
      customQuestion: body.customQuestion ? String(body.customQuestion) : undefined,
      privacyPolicyUrl: body.privacyPolicyUrl ? String(body.privacyPolicyUrl) : undefined,
    });
    return ok({ form }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the Meta lead form.";
    return bad(message, errorStatus(error));
  }
}
