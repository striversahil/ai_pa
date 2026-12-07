// roster.ts — who a push can target: the region's telecallers, every Team Lead
// and every Sales Head, read from the live sales view over HumanResourcesMember
// (mig 0177). One person = one row; there is no second roster table.
//
// The Sales Head owns no sales seat, so the view never lists them — yet they run
// their own dialer phone (report 2026-12-07) and must be able to receive a
// region's book like anyone else. modules/dialer/roster-pure.ts holds the title
// + region rules the dialer uses, so a head is an agent in BOTH surfaces.
import type { CampaignAgent } from '../types';
import { isSalesHeadTitle } from '../../dialer/roster-pure';
import { pushDb } from './db';
import { tlRegions } from '../../../automations/telecalling/regions';

type DialerAgent = CampaignAgent & { covers?: string[] };

/** Ids with an active paired phone (the dialer's device registration). */
async function pairedAgents(db: any): Promise<Set<string>> {
  const res = await db.prepare(`SELECT DISTINCT telecallerId FROM DeviceRegistration WHERE status = 'active'`).all().catch(() => null);
  return new Set(((res?.results ?? []) as any[]).map((r) => String(r.telecallerId)));
}

function toAgent(row: any, region: string, paired: Set<string>): DialerAgent {
  const id = String(row?.id ?? '');
  return {
    key: id,
    region,
    name: String(row?.name ?? ''),
    active: true,
    // Leads wait in the queue until a phone is paired, so an unpaired agent
    // is still a valid destination — `source` tells the UI which is which.
    configured: true,
    source: paired.has(id) ? 'device' : 'none',
  };
}

/**
 * Every active Sales Head. Their HR row carries no `salesType`, so they sit
 * outside every region-roster read; `covers: []` records that they answer for
 * any region (dialerPersonMatches).
 */
export async function listDialerSalesHeads(): Promise<DialerAgent[]> {
  const db = pushDb();
  if (!db) return [];
  const [res, paired] = await Promise.all([
    db.prepare(
      `SELECT id, name, designation FROM HumanResourcesMember
        WHERE coalesce(deleted, 0) = 0 AND coalesce(active, 1) = 1
          AND lower(trim(coalesce(designation, ''))) LIKE '%sales head%'
        ORDER BY id`,
    ).all().catch(() => null),
    pairedAgents(db),
  ]);
  return ((res?.results ?? []) as any[])
    .filter((r) => isSalesHeadTitle(String(r.designation ?? '')))
    .map((r) => ({ ...toAgent(r, '', paired), covers: [], kind: 'sales_head' as const }));
}

/** Region roster telecallers, sorted by id so the split buckets stay stable. */
export async function listDialerAgents(region: string): Promise<DialerAgent[]> {
  const db = pushDb();
  if (!db) return [];
  const [res, paired] = await Promise.all([
    db.prepare(
      `SELECT id, name FROM Telecaller
        WHERE region = ? AND (type IS NULL OR type = '' OR type = 'telecaller') AND (deleted IS NULL OR deleted = 0)
        ORDER BY id`,
    ).bind(region).all().catch(() => null),
    pairedAgents(db),
  ]);
  return ((res?.results ?? []) as any[]).map((r) => toAgent(r, region, paired));
}

/** Every roster Team Lead (`covers` hints which regions they answer for). */
export async function listDialerTeamLeads(): Promise<DialerAgent[]> {
  const db = pushDb();
  if (!db) return [];
  const [res, paired] = await Promise.all([
    db.prepare(`SELECT id, name, region, regions FROM Telecaller WHERE type = 'team_lead' AND (deleted IS NULL OR deleted = 0) ORDER BY id`).all().catch(() => null),
    pairedAgents(db),
  ]);
  return ((res?.results ?? []) as any[]).map((r) => ({
    ...toAgent(r, String(r.region ?? ''), paired),
    covers: tlRegions({ region: r.region, regions: r.regions }),
    kind: 'team_lead' as const,
  }));
}
