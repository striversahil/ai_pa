// employee-access-pure.ts — pure HR-active access rule (no DB/cache imports)
// so the guard can bundle and test it without the Worker logger stack.
import { cleanDisplayName, employeeEmailTokens } from '../../shared/employee-name';

export type EmployeeAccessStatus = 'active' | 'inactive' | 'unlinked';

export interface EmployeeAccessResult {
  status: EmployeeAccessStatus;
  employeeId?: string;
}

export interface AccessRow {
  id?: unknown;
  name?: unknown;
  email?: unknown;
  loginEmail?: unknown;
  active?: unknown;
  deleted?: unknown;
}

const flag = (v: unknown): boolean => v === true || v === 1 || v === '1' || v === 'true';
const activeRow = (r: AccessRow): boolean => !flag(r.deleted)
  && !(r.active === false || r.active === 0 || r.active === '0' || r.active === 'false');
const normName = (v: unknown): string => cleanDisplayName(v).toLowerCase();

/** Pure resolution over HR rows (exported for the guard test). */
export function employeeAccessStatusFor(
  me: { user?: { email?: unknown; name?: unknown } | null; isRoot?: boolean } | null | undefined,
  rows: AccessRow[],
): EmployeeAccessResult {
  if (!me?.user) return { status: 'unlinked' };
  if (me.isRoot) return { status: 'active' };
  const list = Array.isArray(rows) ? rows : [];
  const email = String(me.user.email ?? '').trim().toLowerCase();
  const name = normName(me.user.name);

  let matched: AccessRow[] = [];
  if (email) {
    const loginHits = list.filter((r) => employeeEmailTokens(r.loginEmail).includes(email));
    if (loginHits.length) matched = loginHits;
    else matched = list.filter((r) => employeeEmailTokens(r.email).includes(email));
  }
  if (!matched.length && name.length >= 3) {
    const exact = list.filter((r) => normName(r.name) === name);
    if (exact.length) matched = exact;
    else {
      const fuzzy = list.filter((r) => {
        const n = normName(r.name);
        return n && (n.startsWith(name) || name.startsWith(n));
      });
      if (fuzzy.length === 1) matched = fuzzy;
    }
  }
  if (!matched.length) return { status: 'unlinked' };
  const active = matched.find(activeRow);
  if (active) return { status: 'active', employeeId: String(active.id ?? '') };
  return { status: 'inactive', employeeId: String(matched[0]?.id ?? '') };
}

/** Pure email-only resolution (OAuth callback, before a session exists). */
export function employeeAccessStatusForEmail(email: unknown, rows: AccessRow[]): EmployeeAccessResult {
  return employeeAccessStatusFor({ user: { email } }, rows);
}
