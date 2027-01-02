import { AuthScope, AuthRole, AuthUser, AuthError, MeResponse, ROOT_EMAIL } from "./types";
import { AuthStore, createAuthStore } from "./store";
import { buildGoogleAuthUrl, exchangeGoogleCode, GoogleConfig } from "./google";
import { SESSION_COOKIE, SESSION_MAX_AGE, readSessionCookie } from "./session";
import { cached, cacheDel, cacheDelPrefix } from "../../shared/cache";
import { resolveEmployeeAccessForEmail } from "./employee-access";

/** Scope that grants user & role management (Admin panel) WITHOUT root access.
 *  Holders can assign roles, but top-down only: never the root user, never
 *  anything containing the `admin` scope, never anything containing
 *  `user-admin` itself (only root onboards new managers), and never a role
 *  holding a scope the manager themselves was not granted (enforced in routes). */
export const USER_ADMIN_SCOPE = "user-admin";

export const DEFAULT_SCOPES: AuthScope[] = [
  { key: "admin", label: "Administrator", description: "Full access to every view and user management" },
  { key: "dashboard", label: "Dashboard", description: "Main pipeline dashboard" },
  { key: "enquiries", label: "Enquiries", description: "Enquiry tracking board" },
  { key: "founder-ai", label: "Founder AI", description: "Founder assistant and Company Brain" },
  { key: "whatsapp", label: "WhatsApp", description: "WhatsApp inbox and digests" },
  { key: "automations", label: "Automations", description: "Automation registry" },
  { key: "zoho", label: "Zoho Estimates", description: "Zoho estimate queue" },
  { key: "dpp", label: "DPP Prices", description: "DPP price dashboard" },
  { key: "wa-engine", label: "WA Engine", description: "WhatsApp engine monitor" },
  { key: "whatsapp-marketing", label: "WhatsApp Marketing", description: "Marketing campaigns" },
  { key: "sheet-analysis", label: "Sheet Analysis", description: "Sheet analysis dashboard" },
  { key: "brain", label: "Brain", description: "Company Brain search" },
  { key: "autopilot", label: "WhatsApp Autopilot", description: "Autopilot task queue and review dashboard" },
  { key: "telecalling", label: "Telecalling", description: "Telecalling performance dashboard" },
  { key: "sales-head", label: "Sales Head", description: "Sales leaderboard manager — closer picks, region links, roster, history reset" },
  { key: "debtors-tracker", label: "Debtors Tracker", description: "Pending-receivables control desk: debtor ageing, collections ledger and reminder previews" },
  { key: "crm", label: "CRM", description: "CRM active sales orders pipeline" },
  { key: "dispatch", label: "Dispatch Floor", description: "Schedule and dispatch sales orders — the dispatch floor (schedule, reschedule, dispatch, confirm source deletions)" },
  { key: USER_ADMIN_SCOPE, label: "User Manager", description: "Admin panel: assign roles and edit role scopes (cannot touch root user or grant admin access)" },
  { key: "enquiry-tracker", label: "Enquiry Tracker", description: "Enquiry tracking board" },
  { key: "master-data", label: "Customer Master", description: "The Zoho customer book — region/zone, contacts, pipeline history and duplicate review" },
  { key: "master-data-edit", label: "Customer Master — Editor", description: "Edit customer master records. Appointed per user by the sales-head (never granted by role)" },
  { key: "reporting-sheet", label: "Reporting Sheet", description: "Weekly management review — view all departments (read-only unless a department scope is also held)" },
  { key: "sales", label: "Sales Agent", description: "Sales agent identity — roster entry with contact details and incentive mapping" },
  { key: "procurement", label: "Procurement", description: "Procurement view of the enquiry tracker — same pipeline, no client PII and no lead attribution" },
  { key: "enquiry-management", label: "Management Panel", description: "Review rates, quotes, the product line and dispatch under one roof" },
  { key: "samarth", label: "Samarth Overview", description: "One-page concise highlight across all dashboards (Samarth view)" },
  { key: "sahil", label: "Sahil Overview", description: "One-page concise highlight across all dashboards (Sahil view)" },
];

export const DEFAULT_ROLES: AuthRole[] = [
  {
    key: "sales-head",
    label: "Sales Head",
    description: "Sales leaderboard manager — full Controller access (region links, roster, history reset)",
    scopeKeys: ["sales-head", "telecalling", "enquiry-tracker", "zoho", "debtors-tracker"],
    position: "Sales Head",
  },
];

export function getGoogleConfig(env: any): GoogleConfig | null {
  const clientId = env?.GOOGLE_CLIENT_ID || "";
  const clientSecret = env?.GOOGLE_CLIENT_SECRET || "";
  const publicOrigin = env?.AUTH_PUBLIC_ORIGIN || "";
  if (!clientId || !clientSecret || !publicOrigin) return null;
  return {
    clientId,
    clientSecret,
    redirectUri: `${publicOrigin.replace(/\/$/, "")}/api/auth/google/callback`,
  };
}

export function authEnabled(env: any): boolean {
  return getGoogleConfig(env) !== null;
}

/** Seed default categories/scopes so root can immediately assign them. Additive —
 *  upserts any default missing from the DB, so new scopes added in code (e.g. a
 *  new automation dashboard scope) appear in the admin without a DB reset.
 *  Automation rule.json `scope` values (AUTOMATION_SCOPES) are seeded too, so a
 *  newly added dashboard automation is grantable without touching this file —
 *  just declare `scope` in its rule.json (or it defaults to its slug). */
export async function ensureScopesSeeded(store: AuthStore): Promise<void> {
  const existing = await store.listScopes();
  const have = new Set(existing.map((s) => s.key));
  for (const s of DEFAULT_SCOPES) {
    if (!have.has(s.key)) {
      await store.createScope(s.key, s.label, s.description);
      have.add(s.key);
    }
  }
  try {
    const { AUTOMATION_SCOPES } = await import("../automation/registry-worker");
    for (const scope of new Set(Object.values(AUTOMATION_SCOPES))) {
      if (!have.has(scope)) {
        await store.createScope(scope, scope, `Automation dashboard scope (${scope})`);
        have.add(scope);
      }
    }
  } catch {
    // Registry not loadable in this runtime — static defaults still apply.
  }
}

/** Seed default roles (e.g. sales-head) on first use. Additive — creates missing
 *  defaults AND merges any new default scopes into an existing same-key role
 *  (never removes). This is how already-seeded roles pick up new capabilities
 *  like user-admin without a DB reset or touching user assignments. */
export async function ensureRolesSeeded(store: AuthStore): Promise<void> {
  const existing = await store.listRoles();
  const have = new Map(existing.map((r) => [r.key, r]));
  for (const r of DEFAULT_ROLES) {
    const cur = have.get(r.key);
    if (!cur) {
      await store.createRole(r.key, r.label, r.description, r.scopeKeys, (r as any).position ?? null);
      continue;
    }
    const merged = [...new Set([...cur.scopeKeys, ...r.scopeKeys])];
    const wantPos = (r as any).position ?? null;
    const needPos = wantPos && !((cur as any).position ?? null);
    if (merged.length !== cur.scopeKeys.length || needPos) {
      await store.createRole(r.key, cur.label, cur.description, merged, ((cur as any).position ?? wantPos ?? null));
    }
  }
}

export function startLogin(env: any, publicOrigin: string, state: string): { url: string } {
  const cfg = getGoogleConfig(env);
  if (!cfg) throw new AuthError("OAUTH_FAILED", "Google auth is not configured", 500);
  // Override redirect base with the caller-supplied public origin (handles the
  // Pages proxy, where the browser origin differs from the worker's).
  const cfgWithOrigin: GoogleConfig = {
    ...cfg,
    redirectUri: `${publicOrigin.replace(/\/$/, "")}/api/auth/google/callback`,
  };
  return { url: buildGoogleAuthUrl(cfgWithOrigin, state) };
}

export async function completeLogin(
  env: any,
  store: AuthStore,
  code: string,
  publicOrigin: string,
): Promise<{ sessionId: string; user: AuthUser }> {
  const cfg = getGoogleConfig(env);
  if (!cfg) throw new AuthError("OAUTH_FAILED", "Google auth is not configured", 500);
  const cfgWithOrigin: GoogleConfig = {
    ...cfg,
    redirectUri: `${publicOrigin.replace(/\/$/, "")}/api/auth/google/callback`,
  };
  const profile = await exchangeGoogleCode(cfgWithOrigin, code);
  const user = await store.upsertUser(profile);
  // HR active is supreme: never mint a session for a deactivated employee.
  if (!user.isRoot && env?.DB) {
    const access = await resolveEmployeeAccessForEmail(user.email, env.DB).catch(() => ({ status: 'unlinked' as const }));
    if (access.status === 'inactive') {
      throw new AuthError("FORBIDDEN", "Your employee account is inactive in HR. Contact HR to reactivate it.", 403);
    }
  }
  const expiresAt = Date.now() + SESSION_MAX_AGE * 1000;
  const sessionId = await store.createSession(user.id, expiresAt);
  return { sessionId, user };
}

export interface AuthSnapshot {
  user: AuthUser | null;
  scopes: string[];
  roles: string[];
  roleScopes: Record<string, string[]>;
}

/**
 * Assemble MeResponse from ONE batched auth snapshot (user + direct scopes +
 * roles + role→scopes). Single home for the merge: getMe() and the root
 * "view as" overlay (modules/auth/view-as.ts) both build identity here, so an
 * impersonated viewer holds exactly the scopes the target would hold.
 */
export function meFromSnapshot(snap: AuthSnapshot | null | undefined): MeResponse | null {
  if (!snap?.user) return null;
  const roleScopes = new Set<string>();
  for (const roleKey of snap.roles ?? []) {
    for (const s of snap.roleScopes?.[roleKey] || []) roleScopes.add(s);
  }
  const scopes = [...new Set([...(snap.scopes ?? []), ...roleScopes])];
  return toMe(snap.user, scopes, snap.roles ?? []);
}

function toMe(user: AuthUser, scopes: string[], roles: string[]): MeResponse {
  return {
    user,
    scopes,
    roles,
    isRoot: user.isRoot,
    isAdmin: user.isRoot || scopes.includes("admin"),
  };
}

const AUTH_ME_TTL_MS = 60_000;
const authMeKey = (sessionId: string) => `auth:me:${sessionId}`;

export async function getMe(store: AuthStore, sessionId: string | null): Promise<MeResponse | null> {
  if (!sessionId) return null;
  const memo = getMeCache.get(sessionId);
  if (memo) {
    if (memo.expiresAt > Date.now()) return memo.me;
    getMeCache.delete(sessionId);
  }
  // Cross-isolate KV cache (60s): a cold isolate used to re-read session +
  // user + scopes + roles from D1 on every dashboard request. Invalidate on logout + role/scope saves below.
  // Do NOT swallow infrastructure/cache errors into null: null means "no
  // valid session" (401), while a D1/KV failure must surface as 5xx so the
  // browser keeps the still-valid session instead of appearing logged out.
  const me = await cached<MeResponse | null>(authMeKey(sessionId), AUTH_ME_TTL_MS, async () => {
    const sess = await store.getSession(sessionId);
    if (!sess) return null;
    // One-shot batched read (user + scopes + roles + role→scopes) — the auth
    // gate runs on every request, so this collapses 5 D1 queries into 2.
    return meFromSnapshot(await store.getAuthSnapshot(sess.userId));
  });
  if (!me) return null;
  getMeCache.set(sessionId, { me, expiresAt: Date.now() + GET_ME_CACHE_MS });
  return me;
}

// Isolate-local auth cache. Purged by TTL; a separate login/scope change will be
// reflected on the next expiry. 15s keeps chat/whatsapp snappy while admin
// role changes propagate within a few seconds.
const GET_ME_CACHE_MS = 15_000;
const getMeCache = new Map<string, { me: MeResponse; expiresAt: number }>();

/** Invalidate a cached session (e.g. logout, scope change). */
export function invalidateSessionCache(sessionId: string): void {
  getMeCache.delete(sessionId);
  void cacheDel(authMeKey(sessionId)).catch(() => undefined);
}

/** Clear every cached session — used after admin scope/role changes. */
export function invalidateAllSessionCaches(): void {
  getMeCache.clear();
  void cacheDelPrefix('auth:me:').catch(() => undefined);
}

/** Throws AuthError(UNAUTHENTICATED) when no valid session; used as a gate. */
export async function requireUser(store: AuthStore, cookieHeader?: string | null): Promise<MeResponse> {
  const me = await getMe(store, readSessionCookie(cookieHeader));
  if (!me) throw new AuthError("UNAUTHENTICATED", "Authentication required", 401);
  return me;
}

/** Like requireUser, but also demands a specific category/scope (or root/admin). */
export async function requireScope(
  store: AuthStore,
  cookieHeader: string | null | undefined,
  scope: string,
): Promise<MeResponse> {
  const me = await requireUser(store, cookieHeader);
  if (me.isAdmin) return me;
  if (!me.scopes.includes(scope)) {
    throw new AuthError("FORBIDDEN", `Requires '${scope}' permission`, 403);
  }
  return me;
}

/** Top-down delegation check (pure): may a non-root manager holding
 *  `viewerScopes` grant a role holding `scopeKeys`? Returns the blocker
 *  reason, or null when grantable. Root-only scopes (`admin`, `user-admin`)
 *  are never grantable by managers; every other scope must already be held
 *  by the manager. Used by the role-assign endpoint AND by the list
 *  endpoints to hide non-grantable roles/scopes (not just disable them). */
export function roleGrantBlocker(viewerScopes: string[], scopeKeys: string[]): string | null {
  const lowered = scopeKeys.map((s) => String(s).toLowerCase());
  if (lowered.includes("admin")) return "Only root can assign admin access";
  if (lowered.includes(USER_ADMIN_SCOPE)) return "Only root can grant user-management (user-admin) access";
  const have = new Set(viewerScopes.map((s) => String(s).toLowerCase()));
  const beyond = scopeKeys.filter((s) => !have.has(String(s).toLowerCase()));
  if (beyond.length > 0) return `grants '${beyond.join(", ")}' which you don't hold — ask root to grant it to you first`;
  return null;
}

/** Like requireUser, but also demands user-management rights: root/admin or the
 *  user-admin scope. Used as the gate for the Admin panel endpoints;
 *  root-only restrictions (root user, admin scope) are enforced per-endpoint. */
export async function requireManager(
  store: AuthStore,
  cookieHeader: string | null | undefined,
): Promise<MeResponse> {
  const me = await requireUser(store, cookieHeader);
  if (me.isAdmin) return me;
  if (!me.scopes.includes(USER_ADMIN_SCOPE)) {
    throw new AuthError("FORBIDDEN", `Requires '${USER_ADMIN_SCOPE}' permission`, 403);
  }
  return me;
}

/** Requires a signed-in user who has been approved (holds any scope/role) — used
 *  for team-wide features like chat that every approved member may use. */
export function isApproved(me: MeResponse): boolean {
  return me.isAdmin || me.scopes.length > 0 || me.roles.length > 0;
}

// ── Root management helpers ───────────────────────────────────────────────────
export async function listUsers(store: AuthStore) {
  return store.listUsers();
}
export async function listScopes(store: AuthStore) {
  return store.listScopes();
}
export async function createScope(store: AuthStore, key: string, label: string, description: string | null) {
  if (!/^[a-z0-9-]+$/.test(key)) throw new AuthError("FORBIDDEN", "Scope key must be a-z0-9-", 400);
  return store.createScope(key.toLowerCase(), label, description);
}
export async function deleteScope(store: AuthStore, key: string) {
  await store.deleteScope(key);
}
export async function setUserScopes(store: AuthStore, userId: string, keys: string[]) {
  await store.setUserScopes(userId, keys);
  invalidateAllSessionCaches();
}

// ── Role management ───────────────────────────────────────────────────────────
export async function listRoles(store: AuthStore) {
  await ensureScopesSeeded(store);
  await ensureRolesSeeded(store);
  return store.listRoles();
}

export function cleanRolePosition(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, 120) : null;
}

export async function createRole(store: AuthStore, key: string, label: string, description: string | null, scopeKeys: string[], position?: string | null) {
  if (!/^[a-z0-9-]+$/.test(key)) throw new AuthError("FORBIDDEN", "Role key must be a-z0-9-", 400);
  if (!Array.isArray(scopeKeys)) throw new AuthError("FORBIDDEN", "scopeKeys must be an array", 400);
  // Validate against the scopes that actually exist (any scope is grantable —
  // dashboard scopes and the automations/enquiries views alike). Unknown/typo
  // scope keys are rejected so a role never silently grants nothing.
  const known = new Set((await store.listScopes()).map((s) => s.key));
  const invalid = scopeKeys.filter((s) => !known.has(s));
  if (invalid.length > 0) {
    throw new AuthError(
      "FORBIDDEN",
      `Unknown scope(s) in role: ${invalid.join(", ")}`,
      400,
    );
  }
  const out = await store.createRole(key.toLowerCase(), label, description, [...new Set(scopeKeys)], cleanRolePosition(position));
  invalidateAllSessionCaches();
  return out;
}

export async function updateRole(store: AuthStore, key: string, patch: { label?: string; description?: string | null; scopeKeys?: string[]; position?: string | null }) {
  if (!key) throw new AuthError("FORBIDDEN", "role key required", 400);
  if (patch.scopeKeys !== undefined) {
    if (!Array.isArray(patch.scopeKeys)) throw new AuthError("FORBIDDEN", "scopeKeys must be an array", 400);
    const known = new Set((await store.listScopes()).map((s) => s.key));
    const invalid = patch.scopeKeys.filter((s) => !known.has(s));
    if (invalid.length > 0) {
      throw new AuthError("FORBIDDEN", `Unknown scope(s) in role: ${invalid.join(", ")}`, 400);
    }
  }
  const storeAny = store as any;
  if (typeof storeAny.updateRole !== "function") throw new AuthError("FORBIDDEN", "role update not supported", 500);
  const out = await storeAny.updateRole(key.toLowerCase(), {
    ...(patch.label !== undefined ? { label: patch.label } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.scopeKeys !== undefined ? { scopeKeys: [...new Set(patch.scopeKeys)] } : {}),
    ...(patch.position !== undefined ? { position: cleanRolePosition(patch.position) } : {}),
  });
  invalidateAllSessionCaches();
  return out;
}

export async function deleteRole(store: AuthStore, key: string) {
  await store.deleteRole(key);
  invalidateAllSessionCaches();
}

export async function setUserRoles(store: AuthStore, userId: string, keys: string[]) {
  await store.setUserRoles(userId, keys);
  invalidateAllSessionCaches();
}

/** Hard-remove a login (user row + scopes + roles + all sessions). Roster
 *  rows are untouched — re-signup returns as Unmapped/no-access. */
export async function deleteUser(store: AuthStore, userId: string) {
  await store.deleteUser(userId);
}

/** Display-name override (never access). Returns the cleaned patch. */
export function cleanProfilePatch(input: { displayName?: unknown }): {
  displayName?: string | null;
} {
  const patch: { displayName?: string | null } = {};
  if (input.displayName !== undefined) {
    const v = String(input.displayName ?? "").trim();
    if (v.length > 200) throw new AuthError("FORBIDDEN", "display name too long (max 200)", 400);
    patch.displayName = v || null;
  }
  return patch;
}

export async function setUserProfile(
  store: AuthStore,
  userId: string,
  patch: { displayName?: string | null },
) {
  await store.updateUserProfile(userId, patch);
}

export { createAuthStore, SESSION_COOKIE, ROOT_EMAIL };
