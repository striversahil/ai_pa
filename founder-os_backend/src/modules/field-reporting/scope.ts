// scope.ts — regional access for field reports, attachments and CSV export.
//
// root/admin/sales-head: every region. Team lead: assigned roster regions.
// Other sales logins: own roster region(s); no roster region = no cross-region
// access. The Worker re-checks this on every route; the UI is advisory.
import { getD1Database } from "../../shared/prisma-d1";
import { ScopeKeys } from "../auth/types";
import { campaignAccess } from "../campaigns/access";
import { resolveSelfTelecallerId } from "../telecalling/self-roster";
import { tlRegions } from "../../automations/telecalling/regions";
import { canAccessFieldRegion, type FieldReportScope } from "./scope-pure";

export { canAccessFieldRegion, type FieldReportScope } from "./scope-pure";

function upperList(values: unknown): string[] {
  const out: string[] = [];
  for (const raw of Array.isArray(values) ? values : []) {
    const code = String(raw ?? "").trim().toUpperCase();
    if (/^R[1-4]$/.test(code) && !out.includes(code)) out.push(code);
  }
  return out;
}

export async function fieldReportScope(me: any): Promise<FieldReportScope> {
  if (!me) return { allRegions: false, regions: [], canView: false };
  if (me.isAdmin || me.isRoot) return { allRegions: true, regions: [], canView: true };
  const scopes = new Set(((me.scopes ?? []) as string[]).map((s) => String(s).toLowerCase()));
  const roles = new Set(((me.roles ?? []) as string[]).map((r) => String(r).toLowerCase()));
  if (scopes.has(ScopeKeys.SalesHead) || roles.has("sales-head")) {
    return { allRegions: true, regions: [], canView: true };
  }
  const access = await campaignAccess(me).catch(() => null);
  if (access?.canView) {
    if (access.manageAll) return { allRegions: true, regions: [], canView: true };
    const regions = upperList(access.regions);
    return { allRegions: false, regions, canView: regions.length > 0 };
  }
  const selfId = await resolveSelfTelecallerId(me).catch(() => null);
  if (!selfId) return { allRegions: false, regions: [], canView: false };
  const db = getD1Database() as any;
  const row: any = await db?.prepare(
    'SELECT type, region, region2, regions FROM Telecaller WHERE id = ? LIMIT 1',
  ).bind(selfId).first().catch(() => null);
  const regions = upperList(tlRegions({ region: row?.region, region2: row?.region2, regions: row?.regions }));
  return { allRegions: false, regions, canView: regions.length > 0 };
}


