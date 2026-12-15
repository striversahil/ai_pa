// modules/ops/identity.ts — resolve the live-socket tags for a viewer.
//
// HR identity is not login identity (§8.3): the notification inbox keys on the
// HR employee key (`HumanResourcesMember.id`), while the socket knows the auth
// user id. Resolve both so a live push can reach the right tab without leaking
// to every tab.
import type { MeResponse } from '../auth/types';

/**
 * HR employee key for a viewer: email match first (the roster is the source of
 * truth), then the core user link. Empty when the login is unlinked — that is an
 * honest "no inbox yet", never an error.
 */
export async function resolveEmployeeKey(db: any, me: MeResponse | null, email?: string): Promise<string> {
  const e = String(email ?? me?.user?.email ?? '').trim().toLowerCase();
  if (db?.prepare && e) {
    try {
      const row: any = await db
        .prepare(
          `SELECT "id" FROM "HumanResourcesMember"
            WHERE "deleted" = 0 AND (lower("email") = ? OR lower("loginEmail") = ?)
            ORDER BY "active" DESC LIMIT 1`,
        )
        .bind(e, e)
        .first();
      if (row?.id) return String(row.id);
    } catch {
      /* table absent in a stripped env → fall through to the link */
    }
  }
  const uid = String(me?.user?.id ?? '');
  if (db?.prepare && uid) {
    try {
      const row: any = await db
        .prepare(`SELECT "employeeId" FROM "core_user_link" WHERE "authUserId" = ?`)
        .bind(uid)
        .first();
      if (row?.employeeId) return String(row.employeeId);
    } catch {
      /* ignore */
    }
  }
  return '';
}

/** Tags a socket carries so broadcasts can target it (never the global socket). */
export function viewerTags(me: MeResponse | null, employeeKey: string): string[] {
  const tags: string[] = [];
  const uid = String(me?.user?.id ?? '').trim();
  if (uid) tags.push(`user:${uid}`);
  if (employeeKey) tags.push(`emp:${employeeKey}`);
  return tags;
}

/** Tag for a notification recipient (the inbox employee key). */
export function employeeTag(employeeKey: string): string {
  const k = String(employeeKey ?? '').trim();
  return k ? `emp:${k}` : '';
}