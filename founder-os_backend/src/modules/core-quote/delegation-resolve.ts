// core-quote/delegation-resolve.ts — eligible Employee Master recipients.
//
// Recipient = active HR employee record linked to an active platform login
// that ALREADY has quotation visibility (admin/root or telecalling, including
// the sales-head implied bundle). Selecting somebody never grants access.
import { expandScopes } from '../auth/implied';
import { employeeDisplayName, employeeEmailTokens } from '../../shared/employee-name';
import type { EligibleDelegate } from './delegation-types';

type Db = D1Database;

interface AuthRow {
  id: string;
  email: string;
  name: string;
  displayName: string;
  isRoot: number | boolean;
  canUseQuotes: boolean;
}

const rows = async (db: Db, sql: string): Promise<any[]> => {
  try {
    const res: any = await db.prepare(sql).all();
    return (res?.results ?? []) as any[];
  } catch {
    return [];
  }
};

/** People who may be chosen in Escalate To. The caller is never returned. */
export async function eligibleDelegates(db: Db | undefined, excludeUserId = ''): Promise<EligibleDelegate[]> {
  if (!db?.prepare) return [];
  const [users, direct, roleScopes, members] = await Promise.all([
    rows(db, `SELECT id, email, name, COALESCE(displayName, '') AS displayName, isRoot FROM auth_user`),
    rows(db, `SELECT userId, scopeKey FROM auth_user_scope`),
    rows(db, `SELECT ur.userId AS userId, rs.scopeKey AS scopeKey
                 FROM auth_user_role ur JOIN auth_role_scope rs ON rs.roleKey = ur.roleKey`),
    rows(db, `SELECT id, name, characterName, useCharacterName, displayNameMode, designation,
                     department, email, loginEmail, "order"
                FROM "HumanResourcesMember"
               WHERE COALESCE(deleted, 0) = 0 AND COALESCE(active, 1) = 1
               ORDER BY "order" ASC, name COLLATE NOCASE ASC`),
  ]);
  const scopesByUser = new Map<string, string[]>();
  const addScope = (userId: unknown, scope: unknown) => {
    const id = String(userId ?? '');
    if (!id || !scope) return;
    const list = scopesByUser.get(id) ?? [];
    list.push(String(scope));
    scopesByUser.set(id, list);
  };
  for (const r of direct) addScope(r.userId, r.scopeKey);
  for (const r of roleScopes) addScope(r.userId, r.scopeKey);

  const auth: AuthRow[] = users.map((u) => {
    const expanded = expandScopes(scopesByUser.get(String(u.id)) ?? []);
    return {
      id: String(u.id), email: String(u.email ?? '').trim().toLowerCase(),
      name: String(u.name ?? ''), displayName: String(u.displayName ?? ''),
      isRoot: !!u.isRoot,
      canUseQuotes: !!u.isRoot || expanded.has('admin') || expanded.has('telecalling'),
    };
  }).filter((u) => u.canUseQuotes && u.email && u.id !== excludeUserId);

  const byEmail = new Map<string, AuthRow[]>();
  for (const user of auth) {
    const list = byEmail.get(user.email) ?? [];
    list.push(user);
    byEmail.set(user.email, list);
  }
  const matchUser = (value: unknown): AuthRow | null => {
    const hits = [...new Set(employeeEmailTokens(value).flatMap((email) => byEmail.get(email) ?? []))];
    return hits.length === 1 ? hits[0] : null;
  };

  const out: EligibleDelegate[] = [];
  const usedUsers = new Set<string>();
  for (const member of members) {
    const user = matchUser(member.loginEmail) ?? matchUser(member.email);
    if (!user || usedUsers.has(user.id)) continue;
    usedUsers.add(user.id);
    const designation = String(member.designation ?? '').trim();
    out.push({
      memberId: String(member.id),
      userId: user.id,
      name: employeeDisplayName(member) || user.displayName || user.name || user.email,
      designation,
      department: String(member.department ?? '').trim(),
    });
  }
  return out;
}
