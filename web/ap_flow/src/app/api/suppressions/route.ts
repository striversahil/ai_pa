import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getCurrentUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { getSendingSettings } from "@/lib/settings";
import { bad, ok } from "@/lib/http";

export async function GET(): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const result = await q("SELECT * FROM suppressions ORDER BY created_at DESC");
  return ok({ suppressions: result.rows });
}

export async function POST(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  try {
    const body = (await request.json()) as { phone?: string; reason?: string };
    const settings = await getSendingSettings();
    const phone = normalizePhone(body.phone || "", settings.defaultCountry);
    if (!phone) return bad("Enter a valid phone number in international format.");
    await q(
      "INSERT INTO suppressions (id, phone, reason, source) VALUES ($1,$2,$3,'manual') ON CONFLICT (phone) DO NOTHING",
      [randomUUID(), phone, String(body.reason || "Manual opt-out").trim() || "Manual opt-out"]
    );
    return ok({ ok: true, phone }, 201);
  } catch (error) {
    return bad(error instanceof Error ? error.message : "Could not add suppression.");
  }
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return bad("Sign in required.", 401);
  const raw = new URL(request.url).searchParams.get("phone") || "";
  const settings = await getSendingSettings();
  const phone = normalizePhone(raw, settings.defaultCountry);
  if (!phone) return bad("Invalid phone number.");
  await q("DELETE FROM suppressions WHERE phone = $1", [phone]);
  return ok({ ok: true });
}
