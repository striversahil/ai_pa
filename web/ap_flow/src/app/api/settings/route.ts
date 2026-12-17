import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getPublicSettings, saveMetaAdsSettings, saveMetaSettings, saveSendingSettings } from "@/lib/settings";
import type { MetaAdsInput } from "@/lib/settings";
import { saveEmailSettings } from "@/lib/email-settings";
import type { EmailSettingsInput } from "@/lib/email-types";
import { bad, ok } from "@/lib/http";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  return ok({ settings: await getPublicSettings() });
}

export async function PUT(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const body = (await request.json()) as {
      meta?: {
        wabaId?: string;
        phoneNumberId?: string;
        appId?: string;
        graphVersion?: string;
        verifyToken?: string;
        accessToken?: string;
        appSecret?: string;
        clearToken?: boolean;
      };
      metaAds?: MetaAdsInput;
      email?: EmailSettingsInput;
      sending?: { defaultCountry?: string; maxRate?: number };
    };
    if (body.meta) {
      await saveMetaSettings({
        wabaId: body.meta.wabaId?.trim(),
        phoneNumberId: body.meta.phoneNumberId?.trim(),
        appId: body.meta.appId?.trim(),
        graphVersion: body.meta.graphVersion?.trim(),
        verifyToken: body.meta.verifyToken?.trim(),
        accessToken: body.meta.accessToken,
        appSecret: body.meta.appSecret,
        clearToken: body.meta.clearToken,
      });
    }
    if (body.metaAds) {
      await saveMetaAdsSettings(body.metaAds);
    }
    if (body.email) {
      await saveEmailSettings(body.email);
    }
    if (body.sending) {
      await saveSendingSettings({
        defaultCountry: body.sending.defaultCountry,
        maxRate: body.sending.maxRate,
      });
    }
    return ok({ settings: await getPublicSettings() });
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not save settings.");
  }
}
