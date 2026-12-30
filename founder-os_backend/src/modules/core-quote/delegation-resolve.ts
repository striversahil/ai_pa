// core-quote/delegation-resolve.ts — eligible quotation delegation recipients.
//
// 1. Active Employee Master members linked to an active login that already has
//    quotation or Management Panel visibility.
// 2. Active MD/Managing Director-position logins even when they have no HR
//    roster row (founder/leadership accounts are not always Employee Master rows).
// Selecting somebody never grants access.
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
  canReceive: boolean;
  mdPosition: string;
}

const rows = async (db: Db, sql: string): Promise<any[]> => {
  try {
    const res: any = await db.prepare(sql).all();
    return (res?.results ?? []) as any[];
  } catch {
    return [];
  }
};

const normPosition = (value: unknown) => String(value ?? '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
const isMdPosition = (value: unknown) => ['md', 'managing director'].includes(normPosition(value));
function mdRolePosition(role: any): string {
  if (!role) return '';
  const position = String(role.position ?? '').trim();
  if (isMdPosition(position)) return position;
  const label = String(role.label ?? '').trim();
  if (isMdPosition(label)) return label;
  if (normPosition(role.key) === 'md') return label || 'MD';
  return '';
}

/** People who may be chosen in Escalate To. The caller is never returned. */
export async function eligibleDelegates(db: Db | undefined, excludeUserId = ''): Promise<EligibleDelegate[]> {
  if (!db?.prepare) return [];
  const [users, direct, roleScopes, roles, userRoles, members] = await Promise.all([
    rows(db, `SELECT id, email, name, COALESCE(displayName, '') AS displayName, COALESCE(positionOverride, '') AS positionOverride, isRoot FROM auth_user`),
    rows(db, `SELECT userId, scopeKey FROM auth_user_scope`),
    rows(db, `SELECT ur.userId AS userId, rs.scopeKey AS scopeKey
                 FROM auth_user_role ur JOIN auth_role_scope rs ON rs.roleKey = ur.roleKey`),
    rows(db, `SELECT key, label, COALESCE(position, '') AS position FROM auth_role`),
    rows(db, `SELECT userId, roleKey FROM auth_user_role`),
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
  const roleByKey = new Map(roles.map((r) => [String(r.key), r]));
  const mdByUser = new Map<string, string>();
  for (const assignment of userRoles) {
    const position = mdRolePosition(roleByKey.get(String(assignment.roleKey)));
    const userId = String(assignment.userId ?? '');
    if (position && userId && !mdByUser.has(userId)) mdByUser.set(userId, position);
  }

  const auth: AuthRow[] = users.map((u) => {
    const id = String(u.id);
    const expanded = expandScopes(scopesByUser.get(id) ?? []);
    const mdPosition = mdByUser.get(id) || (isMdPosition(u.positionOverride) ? String(u.positionOverride).trim() : '');
    return {
      id, email: String(u.email ?? '').trim().toLowerCase(),
      name: String(u.name ?? ''), displayName: String(u.displayName ?? ''),
      isRoot: !!u.isRoot, mdPosition,
      canReceive: !!u.isRoot || expanded.has('admin') || expanded.has('telecalling')
        || expanded.has('enquiry-management'),
    };
  }).filter((u) => u.canReceive && u.email && u.id !== excludeUserId);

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
    const designation = String(member.designation ?? '').trim() || user.mdPosition;
    out.push({
      memberId: String(member.id), userId: user.id,
      name: employeeDisplayName(member) || user.displayName || user.name || user.email,
      designation, department: String(member.department ?? '').trim(),
    });
  }
  // MD/leadership logins are eligible without an Employee Master row.
  for (const user of auth) {
    if (usedUsers.has(user.id) || !user.mdPosition) continue;
    usedUsers.add(user.id);
    out.push({
      memberId: '', userId: user.id,
      name: user.displayName || user.name || user.email,
      designation: user.mdPosition, department: '',
    });
  }
  return out;
}
