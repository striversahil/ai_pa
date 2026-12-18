// Data loaders for the display-name rules (see ./employee-name.ts).
// Kept separate so the pure formatter stays framework-free.
import { prisma } from './prisma';
import {
  buildDisplayNameIndex,
  buildEmployeeNameIndex,
  displayNameForAuthUser,
  displayNameForLabel,
  employeeDisplayName,
  type AuthNameFields,
  type DisplayNameIndex,
  type EmployeeEmailFields,
  type EmployeeNameFields,
} from './employee-name';

const EMPLOYEE_SELECT = {
  name: true, characterName: true, useCharacterName: true, displayNameMode: true,
  designation: true, email: true, loginEmail: true,
} as const;

/** HR members only — enough for sales/leaderboard email resolution. */
export async function loadEmployeeNameIndex(): Promise<Map<string, EmployeeNameFields>> {
  const rows = (await prisma.humanResourcesMember.findMany({
    where: { deleted: false },
    select: EMPLOYEE_SELECT,
  })) as EmployeeEmailFields[];
  return buildEmployeeNameIndex(rows);
}

/** HR member id -> current dashboard display name (legal/character/designation). */
export async function loadEmployeeDisplayById(ids?: string[]): Promise<Map<string, string>> {
  const wanted = [...new Set((ids ?? []).map((id) => String(id ?? '').trim()).filter(Boolean))];
  const rows = (await prisma.humanResourcesMember.findMany({
    where: wanted.length
      ? { id: { in: wanted } }
      : { deleted: false },
  })) as EmployeeNameFields[] & { id?: unknown }[];
  const out = new Map<string, string>();
  for (const row of rows) {
    const id = String((row as any)?.id ?? '');
    if (!id) continue;
    const display = employeeDisplayName(row as any);
    if (display) out.set(id, display);
  }
  return out;
}

/** HR members + auth users — chat names and free-text audit labels. */
/**
 * Auth rows are raw D1 (`auth_user`) in the Worker, where the Prisma shim has
 * no `authUser` model. Try the raw table first, then the Express Prisma model;
 * either may be absent. Never let a missing auth table break an HR read.
 */
async function loadAuthNameRows(): Promise<AuthNameFields[]> {
  try {
    const raw = (prisma as any).$queryRawUnsafe;
    if (typeof raw === 'function') {
      const rows = await raw.call(prisma, 'SELECT id, name, email, displayName FROM auth_user');
      if (Array.isArray(rows)) return rows as AuthNameFields[];
    }
  } catch { /* Worker path may not have the raw table in minimal DBs */ }
  try {
    const model = (prisma as any).authUser;
    if (model?.findMany) {
      return await model.findMany({ select: { id: true, name: true, email: true, displayName: true } });
    }
  } catch { /* auth table unavailable */ }
  return [];
}

/** HR members + auth users — chat names and free-text audit labels. */
export async function loadDisplayNameIndex(): Promise<DisplayNameIndex> {
  const [employees, users] = await Promise.all([
    prisma.humanResourcesMember.findMany({
      where: { deleted: false },
      select: EMPLOYEE_SELECT,
    }) as Promise<EmployeeEmailFields[]>,
    loadAuthNameRows(),
  ]);
  return buildDisplayNameIndex(employees, users);
}

/** Active platform name for one signed-in user: HR display name (legal /
 *  character / designation per the employee record) → auth displayName →
 *  auth name → email. Never the roster/Google fallback when an HR row exists. */
export async function resolvePlatformActorName(user: AuthNameFields | null | undefined): Promise<string> {
  if (!user) return 'Sales';
  try {
    const index = await loadDisplayNameIndex();
    const name = displayNameForAuthUser(index, user);
    if (name) return name;
  } catch { /* auth/HR read unavailable — fall back below */ }
  return String((user as any)?.displayName || user?.name || user?.email || 'Sales');
}

/** Resolve a stored free-text name (e.g. legacy `createdBy` / `salesperson`)
 *  to the person's active platform display name; unknown labels stay as-is. */
export async function loadLabelResolver(): Promise<(label: unknown) => string> {
  let index: DisplayNameIndex | null = null;
  try { index = await loadDisplayNameIndex(); } catch { /* keep stored label */ }
  return (label) => {
    const raw = String(label ?? '');
    return index ? displayNameForLabel(index, raw, raw) : raw;
  };
}
