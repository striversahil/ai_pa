// modules/auth/employee-access.ts — HR active status → platform access.
//
// Founder rule (2026-12-25): an employee who is inactive in HR must not be able
// to use the platform, even if Users & Permissions still holds dashboard
// grants. Root is always exempt. The rule is enforced at the request gate,
// /api/auth/me, and the OAuth callback so every entry point agrees.
//
// Matching mirrors HR self-resolution: explicit loginEmail first, then contact
// email (comma lists supported), then a unique name match for legacy rows
// without an email link. A shared inbox resolves to ACTIVE when any matched
// employee is active; it blocks only when every matched row is inactive/deleted.
import { cached, cacheDelPrefix } from '../../shared/cache';
import {
  employeeAccessStatusFor,
  employeeAccessStatusForEmail,
  type AccessRow,
  type EmployeeAccessResult,
  type EmployeeAccessStatus,
} from './employee-access-pure';

export { employeeAccessStatusFor, employeeAccessStatusForEmail };
export type { AccessRow, EmployeeAccessResult, EmployeeAccessStatus };

async function loadAccessRows(db: any): Promise<AccessRow[]> {
  if (!db || typeof db.prepare !== 'function') return [];
  try {
    const res = await db
      .prepare('SELECT id, name, email, loginEmail, active, deleted FROM "HumanResourcesMember"')
      .all();
    return ((res as any)?.results ?? []) as AccessRow[];
  } catch {
    return [];
  }
}

const ACCESS_TTL_MS = 60_000;
const accessKey = (userId: string) => `auth:emp-access:${userId}`;

/** Viewer → HR active status (cached; invalidated on HR employee writes). */
export async function resolveEmployeeAccess(
  me: { user?: { id?: unknown; email?: unknown; name?: unknown } | null; isRoot?: boolean } | null | undefined,
  db: any,
): Promise<EmployeeAccessResult> {
  if (!me?.user) return { status: 'unlinked' };
  if (me.isRoot) return { status: 'active' };
  const userId = String(me.user.id ?? me.user.email ?? '');
  if (!userId || !db) return { status: 'unlinked' };
  return cached<EmployeeAccessResult>(accessKey(userId), ACCESS_TTL_MS, async () => {
    const rows = await loadAccessRows(db);
    return employeeAccessStatusFor(me, rows);
  }).catch(() => ({ status: 'unlinked' as const }));
}

/** Email-only check for login callback (no viewer id yet). */
export async function resolveEmployeeAccessForEmail(email: unknown, db: any): Promise<EmployeeAccessResult> {
  if (!db) return { status: 'unlinked' };
  const rows = await loadAccessRows(db);
  return employeeAccessStatusForEmail(email, rows);
}

/** Invalidate every cached access status after an HR employee write. */
export async function invalidateEmployeeAccessCaches(): Promise<void> {
  await cacheDelPrefix('auth:emp-access:').catch(() => undefined);
}
