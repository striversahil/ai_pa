// Session cookie helpers. We emit a raw `Set-Cookie` header string so the exact
// same code works in Hono (Worker) and Express — both accept a Set-Cookie header.

export const SESSION_COOKIE = "fos_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days (seconds)

export function sessionCookieHeader(id: string, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${id}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${SESSION_MAX_AGE}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookieHeader(secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=`, "HttpOnly", "Path=/", "SameSite=Lax", "Max-Age=0"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function readCookie(name: string, header?: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export const readSessionCookie = (header?: string | null): string | null => readCookie(SESSION_COOKIE, header);

// ── Google sign-in `state` ──────────────────────────────────────────────────
// The callback only accepts an answer to a sign-in THIS browser started;
// otherwise a crafted link could sign someone into another person's account.
const STATE_COOKIE = "fos_oauth_state";
const STATE_MAX_AGE = 60 * 15;

/** Reuses a pending state, so two sign-in tabs do not cancel each other. */
export function loginState(header?: string | null): string {
  const pending = readCookie(STATE_COOKIE, header);
  return pending && /^[a-f0-9-]{36}$/.test(pending) ? pending : crypto.randomUUID();
}

export function stateCookieHeader(state: string, secure: boolean): string {
  const age = state ? STATE_MAX_AGE : 0;
  return `${STATE_COOKIE}=${state}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${age}${secure ? "; Secure" : ""}`;
}

export function stateMatches(state: string | null, header?: string | null): boolean {
  const mine = readCookie(STATE_COOKIE, header);
  return !!state && !!mine && state === mine;
}
