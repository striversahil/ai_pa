// dm-leads/sales-head.ts — resolve the active Sales Head employee.
//
// One rule with the dialer / campaign-push roster: an active
// HumanResourcesMember whose designation matches the Sales Head title.
// A Sales Head owns no sales seat, so the register is the source of truth.
import { isSalesHeadTitle } from '../dialer/roster-pure';

export async function resolveSalesHeadId(db: any): Promise<string> {
  try {
    if (!db || typeof db.prepare !== 'function') return '';
    const res: any = await db.prepare(
      `SELECT id, designation FROM HumanResourcesMember
        WHERE coalesce(deleted, 0) = 0 AND coalesce(active, 1) = 1
          AND lower(trim(coalesce(designation, ''))) LIKE '%sales head%'
        ORDER BY id`,
    ).all().catch(() => null);
    const rows = ((res?.results ?? []) as any[]);
    const hit = rows.find((r) => isSalesHeadTitle(String(r?.designation ?? '')));
    return hit ? String(hit.id ?? '') : '';
  } catch {
    return '';
  }
}
