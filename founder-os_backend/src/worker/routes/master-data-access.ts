// master-data-access.ts — who may open / act on ONE Customer Master record.
// Shared by routes/master-data.ts and the per-record routes (audit trail,
// current estimates, change requests) so the "live agent on this account"
// rule lives in one place.
import { AuthError } from '../../modules/auth/types';
import { canCreateCustomerFromEnquiry, canEditMaster, canViewMaster } from '../../modules/master-data/editors';
import { callViewer } from '../../modules/device-calls/scopes';
import { requireViewer } from '../viewer';

/** The agent whose paired phone is currently on this master record (live drawer). */
export async function liveOnCustomer(c: any, id: string): Promise<boolean> {
  const cv = await callViewer(c).catch(() => null);
  if (!cv?.telecallerId) return false;
  const row: any = await c.env.DB.prepare(
    `SELECT liveCustomerId FROM DeviceRegistration WHERE telecallerId = ? AND status = 'active'
      ORDER BY COALESCE(liveAt, '') DESC LIMIT 1`,
  ).bind(cv.telecallerId).first().catch(() => null);
  return String(row?.liveCustomerId ?? '') === id;
}

/** Manual new client (manager) or the new-enquiry client popup (sales desk). */
export async function requireClientCreator(c: any) {
  const me = await requireViewer(c);
  if (!canCreateCustomerFromEnquiry(me)) throw new AuthError('FORBIDDEN', 'sales access required', 403);
  return me;
}

/** Master viewers, or the agent whose phone is on this record right now. */
export async function requireRecordView(c: any, id: string) {
  const me = await requireViewer(c);
  if (canViewMaster(me)) return me;
  if (await liveOnCustomer(c, id)) return me;
  throw new AuthError('FORBIDDEN', "Requires 'master-data' permission", 403);
}

/** Master editors, or the agent whose phone is on this record right now. */
export async function requireRecordEdit(c: any, id: string) {
  const me = await requireViewer(c);
  if (canEditMaster(me)) return me;
  if (await liveOnCustomer(c, id)) return me;
  throw new AuthError('FORBIDDEN', 'Only appointed customer-master editors can change records', 403);
}
