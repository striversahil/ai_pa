// routes/digital-marketing-guards.ts — access gate for the Digital Marketing
// Product Database tab (the shared Product Line attachments library).
import { AuthError, ScopeKeys } from '../../modules/auth/types';
import { requireViewer } from '../viewer';

/** Digital Marketing workspace scope or admin. */
export async function requireDigitalMarketing(c: any): Promise<void> {
  const me = await requireViewer(c);
  const scopes = (me?.scopes ?? []).map(String);
  if (!me?.isAdmin && !scopes.includes(ScopeKeys.DigitalMarketing)) {
    throw new AuthError('FORBIDDEN', "Requires 'digital-marketing' access", 403);
  }
}
