import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { q } from "./db";
import { envValue } from "./env";
import type { UserRecord } from "./types";

export const SESSION_COOKIE = "waba_session";
const SESSION_DAYS = 7;

function sessionSecret(): string {
  return envValue("SESSION_SECRET") || "wabaflow-development-session";
}

export function createSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000 })
  ).toString("base64url");
  const signature = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  return payload + "." + signature;
}

export function verifySessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<UserRecord | null> {
  try {
    const store = await cookies();
    const userId = verifySessionToken(store.get(SESSION_COOKIE)?.value);
    if (!userId) return null;
    const result = await q<UserRecord>(
      "SELECT id, email, name, role FROM users WHERE id = $1",
      [userId]
    );
    return result.rows[0] ?? null;
  } catch {
    return null;
  }
}
