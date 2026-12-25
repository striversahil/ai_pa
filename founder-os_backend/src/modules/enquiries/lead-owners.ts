// lead-owners.ts — who may be an enquiry's "Lead by" owner.
//
// Sales seats come from the active Telecaller projection. A Sales Head owns no
// sales seat (salesType = '') yet must be selectable and auto-credited on
// their own leads — they come from the active HR register. Shared by the
// /api/enquiries/agents picker, creator resolution, and estimate attribution.
import { listActiveTelecallers } from '../telecalling/self-roster';
import { employeeDisplayName } from '../../shared/employee-name';
import { isLeadEligibleMember, isSalesHeadMember } from './agent-match';

export interface LeadOwner {
  id: string;
  name: string;
  email: string | null;
  type: string;
  region: string;
  tlLevel: string;
  picture: null;
}

export async function listLeadOwners(prisma: any): Promise<LeadOwner[]> {
  const [roster, members] = await Promise.all([
    listActiveTelecallers(prisma).catch(() => [] as any[]),
    prisma.humanResourcesMember.findMany({ where: { deleted: false, active: true } }).catch(() => [] as any[]),
  ]);
  const out: LeadOwner[] = [];
  const seen = new Set<string>();
  for (const t of (roster as any[]) ?? []) {
    if (!t || t.deleted || t.active === false || t.active === 0 || t.absentSince) continue;
    const id = String(t.id ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: String(t.name ?? ''),
      email: t.email ?? null,
      type: String(t.type ?? 'telecaller'),
      region: String(t.region ?? ''),
      tlLevel: String(t.tlLevel ?? ''),
      picture: null,
    });
  }
  for (const m of (members as any[]) ?? []) {
    const id = String(m?.id ?? '');
    if (!id || seen.has(id)) continue;
    // Sales seats are handled by the roster pass (including its absent filter).
    if (String(m.salesType ?? '').trim()) continue;
    if (!isSalesHeadMember(m)) continue;
    seen.add(id);
    out.push({
      id,
      name: employeeDisplayName(m) || String(m.name ?? ''),
      email: m.loginEmail || m.email || null,
      type: 'sales_head',
      region: '',
      tlLevel: '',
      picture: null,
    });
  }
  return out;
}

/** True when the id belongs to a lead owner — active sales seat / Sales Head,
 *  or a former Sales employee kept for historical estimate attribution. */
export async function isLeadOwnerId(prisma: any, id: string): Promise<boolean> {
  const key = String(id ?? '').trim();
  if (!key) return false;
  try {
    const m: any = await prisma.humanResourcesMember.findUnique({ where: { id: key } }).catch(() => null);
    if (m && !m.deleted) {
      if (isLeadEligibleMember(m)) return true;
      const dept = String(m.department ?? '').trim().toLowerCase();
      const designation = String(m.designation ?? '');
      if (dept === 'sales' || /\bsales\s*head\b/i.test(designation)) return true;
    }
  } catch { /* fall through */ }
  try {
    const t: any = await prisma.telecaller.findUnique({ where: { id: key } }).catch(() => null);
    return !!(t && !t.deleted);
  } catch { return false; }
}

/** Display name for a lead owner id (sales seat first, then HR register). */
export async function leadOwnerNameById(prisma: any, id: string | null | undefined): Promise<string | null> {
  const key = String(id ?? '').trim();
  if (!key) return null;
  try {
    const t: any = await prisma.telecaller.findUnique({ where: { id: key }, select: { name: true } }).catch(() => null);
    if (t?.name) return String(t.name);
  } catch { /* fall through to HR register */ }
  try {
    const m: any = await prisma.humanResourcesMember.findUnique({ where: { id: key } }).catch(() => null);
    if (m) return employeeDisplayName(m) || String(m.name ?? '') || null;
  } catch { /* ignore */ }
  return null;
}
