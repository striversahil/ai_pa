// roster.ts — who a push can target: the region's telecallers, every Team Lead
// and every Sales Head, read from the live sales view over HumanResourcesMember
// (mig 0177). One person = one row; there is no second roster table.
//
// The Sales Head owns no sales seat, so the view never lists them — yet they run
// their own dialer phone (report 2026-12-07) and must be able to receive a
// region's book like anyone else. modules/dialer/roster-pure.ts holds the title
// + region rules the dialer uses, so a head is an agent in BOTH surfaces.
import { employeeDisplayName } from '../../../shared/employee-name';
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
    // The HR display choice (legal/character/designation) when present.
    name: employeeDisplayName({
      name: row?.name,
      characterName: row?.hCharacterName,
      useCharacterName: !!row?.hUseCharacterName,
      displayNameMode: row?.hDisplayNameMode,
      designation: row?.hDesignation ?? row?.designation,
    }) || String(row?.name ?? ''),
    active: true,
    // Leads wait in the queue until a phone is paired, so an unpaired agent
    // is still a valid destination — `source` tells the UI which is which.
    configured: true,
    source: paired.has(id) ? 'device' : 'none',
  };
}

const HR_DISPLAY_JOIN = `LEFT JOIN HumanResourcesMember h ON h.id = t.id AND coalesce(h.deleted, 0) = 0`;
const HR_DISPLAY_SELECT = `, h.characterName AS hCharacterName, h.useCharacterName AS hUseCharacterName,
  h.displayNameMode AS hDisplayNameMode, h.designation AS hDesignation`;

async function runWithDisplayFallback(db: any, sql: string, bind: any[] = []): Promise<any[]> {
  const res: any = await db.prepare(sql).bind(...bind).all().catch(() => null);
  if (res) return (res?.results ?? []) as any[];
  // Old DB without the migration-0240 column: retry without display columns.
  const legacy = sql.replace(HR_DISPLAY_SELECT, '').replace(HR_DISPLAY_JOIN, '');
  const retry: any = await db.prepare(legacy).bind(...bind).all().catch(() => null);
  return ((retry as any)?.results ?? []) as any[];
}
export async function listDialerSalesHeads(): Promise<DialerAgent[]> {
  const db = pushDb();
  if (!db) return [];
  const [res, paired] = await Promise.all([
    runWithDisplayFallback(db,
      `SELECT id, name, designation, characterName AS hCharacterName,
         useCharacterName AS hUseCharacterName, displayNameMode AS hDisplayNameMode,
         designation AS hDesignation FROM HumanResourcesMember
        WHERE coalesce(deleted, 0) = 0 AND coalesce(active, 1) = 1
          AND lower(trim(coalesce(designation, ''))) LIKE '%sales head%'
        ORDER BY id`),
    pairedAgents(db),
  ]);
  return (res as any[])
    .filter((r) => isSalesHeadTitle(String(r.designation ?? r.hDesignation ?? '')))
    .map((r) => ({ ...toAgent(r, '', paired), covers: [], kind: 'sales_head' as const }));
}

/** Region roster telecallers, sorted by id so the split buckets stay stable. */
export async function listDialerAgents(region: string): Promise<DialerAgent[]> {
  const db = pushDb();
  if (!db) return [];
  const [res, paired] = await Promise.all([
    runWithDisplayFallback(db,
      `SELECT t.id, t.name, t.region ${HR_DISPLAY_SELECT}
         FROM Telecaller t ${HR_DISPLAY_JOIN}
        WHERE t.region = ? AND (t.type IS NULL OR t.type = '' OR t.type = 'telecaller') AND (t.deleted IS NULL OR t.deleted = 0)
        ORDER BY t.id`, [region]),
    pairedAgents(db),
  ]);
  return (res as any[]).map((r) => toAgent(r, region, paired));
}

/** Every roster Team Lead (`covers` hints which regions they answer for). */
export async function listDialerTeamLeads(): Promise<DialerAgent[]> {
  const db = pushDb();
  if (!db) return [];
  const [res, paired] = await Promise.all([
    runWithDisplayFallback(db,
      `SELECT t.id, t.name, t.region, t.regions ${HR_DISPLAY_SELECT}
         FROM Telecaller t ${HR_DISPLAY_JOIN}
        WHERE t.type = 'team_lead' AND (t.deleted IS NULL OR t.deleted = 0) ORDER BY t.id`),
    pairedAgents(db),
  ]);
  return (res as any[]).map((r) => ({
    ...toAgent(r, String(r.region ?? ''), paired),
    covers: tlRegions({ region: r.region, regions: r.regions }),
    kind: 'team_lead' as const,
  }));
}
