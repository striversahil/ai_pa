// ── Dialer campaigns: persistence only (raw D1, mig 0216) ───────────────────
import type { Campaign } from './types';
import { listDialerPeople } from '../dialer/roster';
import { tlRegions } from '../../automations/telecalling/regions';

type Db = D1Database;

const json = <T>(raw: unknown, fallback: T): T => {
  try {
    const v = JSON.parse(String(raw ?? ''));
    return (v ?? fallback) as T;
  } catch {
    return fallback;
  }
};

export function rowToCampaign(r: any): Campaign {
  return {
    id: String(r.id),
    name: String(r.name ?? ''),
    kind: r.kind,
    status: r.status,
    region: String(r.region ?? ''),
    agents: json<string[]>(r.agentsJson, []),
    clientTypes: json<string[]>(r.clientTypesJson, []),
    strategy: r.strategy === 'value' ? 'value' : 'route',
    dailyQuota: Number(r.dailyQuota ?? 0),
    maxDisconnects: Number(r.maxDisconnects ?? 3),
    windowStart: String(r.windowStart ?? ''),
    windowEnd: String(r.windowEnd ?? ''),
    repeatKind: r.repeatKind,
    repeatEvery: Number(r.repeatEvery ?? 1),
    weekdays: json<number[]>(r.weekdaysJson, []),
    startDate: String(r.startDate ?? ''),
    endDate: r.endDate ? String(r.endDate) : null,
    cycle: Number(r.cycle ?? 1),
    createdBy: String(r.createdBy ?? ''),
    createdByName: String(r.createdByName ?? ''),
    updatedByName: String(r.updatedByName ?? ''),
    createdAt: String(r.createdAt ?? ''),
    updatedAt: String(r.updatedAt ?? ''),
  };
}

export async function listCampaigns(db: Db, includeEnded = true): Promise<Campaign[]> {
  const res: any = await db.prepare(
    `SELECT * FROM DialerCampaign ${includeEnded ? '' : "WHERE status <> 'ended'"} ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, createdAt DESC`,
  ).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(rowToCampaign);
}

export async function getCampaign(db: Db, id: string): Promise<Campaign | null> {
  const r: any = await db.prepare('SELECT * FROM DialerCampaign WHERE id = ? LIMIT 1').bind(id).first().catch(() => null);
  return r ? rowToCampaign(r) : null;
}

export async function saveCampaign(db: Db, c: Campaign): Promise<void> {
  await db.prepare(
    `INSERT INTO DialerCampaign(id, name, kind, status, region, agentsJson, clientTypesJson, strategy, dailyQuota, maxDisconnects,
       windowStart, windowEnd, repeatKind, repeatEvery, weekdaysJson, startDate, endDate, cycle, createdBy, createdByName, updatedByName, createdAt, updatedAt)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, status=excluded.status, region=excluded.region,
       agentsJson=excluded.agentsJson, clientTypesJson=excluded.clientTypesJson, strategy=excluded.strategy,
       dailyQuota=excluded.dailyQuota, maxDisconnects=excluded.maxDisconnects, windowStart=excluded.windowStart,
       windowEnd=excluded.windowEnd, repeatKind=excluded.repeatKind, repeatEvery=excluded.repeatEvery,
       weekdaysJson=excluded.weekdaysJson, startDate=excluded.startDate, endDate=excluded.endDate, cycle=excluded.cycle,
       updatedByName=excluded.updatedByName, updatedAt=excluded.updatedAt`,
  ).bind(
    c.id, c.name, c.kind, c.status, c.region, JSON.stringify(c.agents), JSON.stringify(c.clientTypes), c.strategy,
    c.dailyQuota, c.maxDisconnects, c.windowStart, c.windowEnd, c.repeatKind, c.repeatEvery, JSON.stringify(c.weekdays),
    c.startDate, c.endDate, c.cycle, c.createdBy, c.createdByName, c.updatedByName, c.createdAt, c.updatedAt,
  ).run();
}

export async function setCycle(db: Db, id: string, cycle: number): Promise<void> {
  await db.prepare('UPDATE DialerCampaign SET cycle = ?, updatedAt = ? WHERE id = ?').bind(cycle, new Date().toISOString(), id).run();
}

/** Claim today's run (true = this call owns it; false = someone already ran it). */
export async function claimRun(db: Db, campaignId: string, day: string, cycle: number): Promise<boolean> {
  const res: any = await db.prepare(
    `INSERT OR IGNORE INTO DialerCampaignRun(campaignId, day, cycle, queued, note, createdAt) VALUES(?,?,?,0,'',?)`,
  ).bind(campaignId, day, cycle, new Date().toISOString()).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

export async function finishRun(db: Db, campaignId: string, day: string, cycle: number, queued: number, note: string): Promise<void> {
  await db.prepare('UPDATE DialerCampaignRun SET cycle = ?, queued = ?, note = ? WHERE campaignId = ? AND day = ?')
    .bind(cycle, queued, note.slice(0, 300), campaignId, day).run();
}

export async function dropRun(db: Db, campaignId: string, day: string): Promise<void> {
  await db.prepare('DELETE FROM DialerCampaignRun WHERE campaignId = ? AND day = ?').bind(campaignId, day).run();
}

export async function listRuns(db: Db, campaignId: string, limit = 30): Promise<any[]> {
  const res: any = await db.prepare(
    'SELECT day, cycle, queued, note, createdAt FROM DialerCampaignRun WHERE campaignId = ? ORDER BY day DESC LIMIT ?',
  ).bind(campaignId, limit).all().catch(() => ({ results: [] }));
  return (res?.results ?? []) as any[];
}

/** Agent id → region for every seated telecaller (the dialer's roster view). */
export async function agentRegions(db: Db): Promise<Map<string, string>> {
  const res: any = await db.prepare(
    `SELECT id, region FROM Telecaller WHERE (deleted IS NULL OR deleted = 0) AND coalesce(active, 1) = 1`,
  ).all().catch(() => ({ results: [] }));
  return new Map(((res?.results ?? []) as any[]).map((r) => [String(r.id), String(r.region ?? '').trim()]));
}

/** Seated telecallers of one region (the default campaign audience), id-sorted. */
export type CallerRole = 'telecaller' | 'team_lead' | 'sales_head';
export interface Caller { id: string; name: string; role: CallerRole }

/**
 * Everyone who may be put on a campaign of `region` (founder 2026-12-08: team
 * leads and the sales head dial in campaigns too): the region's telecallers,
 * the team leads covering it, and every sales head (pairable since 2026-12-07).
 * The default "everyone" of a campaign stays the telecallers only.
 */
export async function regionCallers(db: Db, region: string): Promise<Caller[]> {
  const [tcs, leads, people] = await Promise.all([
    regionAgents(db, region),
    db.prepare(`SELECT id, name, region, region2, regions FROM Telecaller WHERE type = 'team_lead' AND (deleted IS NULL OR deleted = 0) AND coalesce(active, 1) = 1 ORDER BY name`)
      .all().catch(() => ({ results: [] })),
    listDialerPeople(db).catch(() => []),
  ]);
  const out: Caller[] = tcs.map((a) => ({ ...a, role: 'telecaller' as const }));
  const seen = new Set(out.map((a) => a.id));
  for (const r of ((leads as any)?.results ?? []) as any[]) {
    if (seen.has(String(r.id)) || !tlRegions(r).includes(region as any)) continue;
    out.push({ id: String(r.id), name: String(r.name ?? ''), role: 'team_lead' });
    seen.add(String(r.id));
  }
  for (const p of people) {
    if (p.type !== 'sales_head' || seen.has(p.id)) continue;
    out.push({ id: p.id, name: p.name, role: 'sales_head' });
    seen.add(p.id);
  }
  return out;
}

export async function regionAgents(db: Db, region: string): Promise<Array<{ id: string; name: string }>> {
  const res: any = await db.prepare(
    `SELECT id, name FROM Telecaller
      WHERE region = ? AND (type IS NULL OR type = '' OR type = 'telecaller') AND (deleted IS NULL OR deleted = 0) AND coalesce(active, 1) = 1
      ORDER BY id`,
  ).bind(region).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map((r) => ({ id: String(r.id), name: String(r.name ?? '') }));
}
