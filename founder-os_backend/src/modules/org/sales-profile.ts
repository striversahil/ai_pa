// modules/org/sales-profile.ts — the ONE home for clearing a sales seat.
//
// HR active status is supreme: a deactivated or deleted employee must leave
// the leaderboard immediately, lose every region assignment, and never
// resurrect an old region list when reactivated. Both the HR employee master
// (updateEmployee/deleteEmployee) and the Sales Team & Access save
// (org/write.ts) call this helper so the two write paths cannot drift.
export const CLEARED_SALES_PROFILE = {
  salesType: '',
  salesRegions: '[]',
  salesTeamLeadId: null,
  salesAssignFollowUps: false,
  salesAbsentSince: null,
} as const;

function hasSalesProfile(row: any): boolean {
  if (!row) return false;
  return !!String(row.salesType ?? '')
    || String(row.salesRegions ?? '[]') !== '[]'
    || !!row.salesTeamLeadId
    || row.salesAssignFollowUps === true
    || !!row.salesAbsentSince;
}

/**
 * Clear the sales seat/regions/team-lead link on one employee. Idempotent.
 * Returns true when a row was changed. Also detaches staff who reported to
 * this person when they were a Team Lead, and busts every sales cache.
 */
export async function clearSalesAssignment(
  prisma: any,
  employeeId: string,
  current?: any,
): Promise<boolean> {
  const id = String(employeeId ?? '');
  if (!id) return false;
  let row = current;
  if (!row) {
    row = await prisma.humanResourcesMember.findUnique({ where: { id } }).catch(() => null);
  }
  if (!row) return false;
  const wasLead = String(row.salesType ?? '') === 'team_lead';
  if (!hasSalesProfile(row)) return false;
  await prisma.humanResourcesMember.update({
    where: { id },
    data: { ...CLEARED_SALES_PROFILE },
  });
  if (wasLead) {
    try {
      await prisma.humanResourcesMember.updateMany({
        where: { salesTeamLeadId: id },
        data: { salesTeamLeadId: null },
      });
    } catch { /* staff stay linked until the next save; never block the save */ }
  }
  try { await bustSalesCaches(); } catch { /* non-fatal */ }
  return true;
}

/** Bust every cached sales/leaderboard/field-staff read after a seat change. */
export async function bustSalesCaches(): Promise<void> {
  const { invalidateRiskCache } = await import('../../automations/telecalling/risk');
  await invalidateRiskCache();
  try {
    const { invalidateFieldStaffCache } = await import('../../modules/field-visits/service');
    await invalidateFieldStaffCache();
  } catch { /* non-fatal */ }
  try {
    const { bumpRev } = await import('../../shared/cache');
    await bumpRev('est');
  } catch { /* non-fatal */ }
}
