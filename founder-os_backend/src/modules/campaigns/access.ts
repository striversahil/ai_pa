// ── Dialer campaigns: who may see and manage them ───────────────────────────
// Founder decision 2026-12-08: the Campaigns tab is for the sales head and team
// leads. Sales head / root / admin manage every region; a team lead sees every
// campaign and manages the regions they cover (tlRegions of their roster row).
import { getD1Database } from '../../shared/prisma-d1';
import { resolveSelfTelecallerId } from '../telecalling/self-roster';
import { tlRegions } from '../../automations/telecalling/regions';
import { ScopeKeys } from '../auth/types';
import type { CampaignAccess } from './types';

export function isCampaignManager(me: any): boolean {
  if (!me) return false;
  if (me.isAdmin || me.isRoot) return true;
  const scopes: string[] = me.scopes ?? [];
  const roles: string[] = me.roles ?? [];
  return scopes.includes(ScopeKeys.SalesHead) || roles.includes('sales-head');
}

export async function campaignAccess(me: any): Promise<CampaignAccess> {
  const name = String(me?.user?.name ?? '');
  const id = String(me?.user?.id ?? '');
  if (isCampaignManager(me)) return { canView: true, manageAll: true, regions: [], name, id };
  const selfId = await resolveSelfTelecallerId(me).catch(() => null);
  if (!selfId) return { canView: false, manageAll: false, regions: [], name, id };
  const db = getD1Database() as any;
  const row: any = await db?.prepare('SELECT type, region, regions FROM Telecaller WHERE id = ? LIMIT 1').bind(selfId).first().catch(() => null);
  if (String(row?.type ?? '') !== 'team_lead') return { canView: false, manageAll: false, regions: [], name, id };
  return { canView: true, manageAll: false, regions: tlRegions({ region: row.region, regions: row.regions }), name, id };
}

export function canManageRegion(access: CampaignAccess, region: string): boolean {
  return access.manageAll || access.regions.includes(region);
}
