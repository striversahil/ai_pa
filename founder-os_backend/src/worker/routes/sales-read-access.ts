// routes/sales-read-access.ts — shared Sales workspace read gate + LMS root gate.
import { isApproved, adminScopeError } from '../context';
import { AuthError, ScopeKeys } from '../../modules/auth/types';
import { requireViewer } from '../viewer';

export async function requireSalesRead(c: any): Promise<any> {
  const me: any = await requireViewer(c);
  if (!isApproved(me) && !me?.isAdmin && !me?.isRoot) {
    throw new AuthError('FORBIDDEN', 'Approved sales access required', 403);
  }
  if (me?.isAdmin || me?.isRoot) return me;
  const scopes: string[] = ((me?.scopes ?? []) as string[]).map((s) => String(s).toLowerCase());
  const ok = scopes.includes(ScopeKeys.SalesHead) || scopes.includes(ScopeKeys.Telecalling) || scopes.includes(ScopeKeys.Sales);
  if (!ok) throw new AuthError('FORBIDDEN', "Requires 'telecalling' or Sales access", 403);
  return me;
}

export async function requireLmsRoot(c: any): Promise<any> {
  const me: any = await requireViewer(c);
  if (!me?.isRoot) throw new AuthError('FORBIDDEN', 'root only', 403);
  return me;
}

export { adminScopeError };
