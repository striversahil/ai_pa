import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { bad } from "@/lib/http";

export async function POST(request: Request): Promise<NextResponse> {
  let body: { email?: string; password?: string };
  try {
    body = (await request.json()) as { email?: string; password?: string };
  } catch {
    return bad("Enter your email and password.");
  }
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!email || !password) return bad("Enter your email and password.");
  const user = await one<{ id: string; email: string; password_hash: string; name: string }>(
    "SELECT id, email, password_hash, name FROM users WHERE lower(email) = $1",
    [email]
  );
  if (!user || !verifyPassword(password, user.password_hash)) {
    return bad("Incorrect email or password.", 401);
  }
  const response = NextResponse.json({ ok: true, user: { id: user.id, email: user.email, name: user.name } });
  response.cookies.set(SESSION_COOKIE, createSessionToken(user.id), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}
