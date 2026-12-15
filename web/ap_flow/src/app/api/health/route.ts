import { NextResponse } from "next/server";
import { q } from "@/lib/db";

export async function GET(): Promise<NextResponse> {
  try {
    await q("SELECT 1");
    return NextResponse.json({ ok: true, database: "up", version: "0.2.0" });
  } catch (error) {
    return NextResponse.json(
      { ok: false, database: "down", error: error instanceof Error ? error.message : "unknown" },
      { status: 500 }
    );
  }
}
