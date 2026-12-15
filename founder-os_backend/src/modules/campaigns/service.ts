// ── Dialer campaigns: orchestration (create/edit/status/list/detail) ────────
import { getConfig } from '../dialer/queue';
import { zoneForRegion } from '../customer-push/pure';
import { canManageRegion } from './access';
import { campaignAgents, releaseCampaign } from './engine';
import { breakdowns, coverage, kpisFor } from './kpis';
import { isLive, istDayOf, nextRun, normalizeCampaign, schedulesCollide } from './pure';
import { dropRun, getCampaign, listCampaigns, listRuns, regionAgents, regionCallers, saveCampaign, type Caller } from './store';
import { listDialerPeople } from '../dialer/roster';
import { CampaignError, KIND_LABEL, type Campaign, type CampaignAccess, type CampaignDetail, type CampaignStatus, type CampaignView } from './types';

type Db = D1Database;

/** Seats + sales heads (a head dials with no seat), by id. */
async function agentNames(db: Db): Promise<Record<string, string>> {
  const [res, people] = await Promise.all([
    db.prepare('SELECT id, name FROM Telecaller').all().catch(() => ({ results: [] })),
    listDialerPeople(db).catch(() => []),
  ]);
  const out: Record<string, string> = Object.fromEntries((((res as any)?.results ?? []) as any[]).map((r) => [String(r.id), String(r.name ?? '')]));
  // listDialerPeople resolves the HR display choice (legal/character/
  // designation) — it wins over the raw seat-view name everywhere.
  for (const p of people) out[p.id] = p.name;
  return out;
}

export async function listView(db: Db): Promise<CampaignView[]> {
  const [campaigns, cfg, names] = await Promise.all([listCampaigns(db, true), getConfig(db), agentNames(db)]);
  const kpis = await kpisFor(db, cfg, campaigns);
  const now = new Date();
  return Promise.all(campaigns.map(async (c) => {
    const k = kpis.get(c.id)!;
    if (c.kind === 'lead_gen' && c.status !== 'ended') Object.assign(k, await coverage(db, c, zoneForRegion(c.region)));
    return { ...c, kindLabel: KIND_LABEL[c.kind], liveNow: isLive(c, now), nextRun: nextRun(c, now), kpis: k, agentNames: names };
  }));
}

export async function detail(db: Db, id: string): Promise<CampaignDetail> {
  const views = await listView(db);
  const campaign = views.find((v) => v.id === id);
  if (!campaign) throw new CampaignError('Campaign not found', 404);
  const cfg = await getConfig(db);
  const [parts, runs] = await Promise.all([breakdowns(db, cfg, id, campaign.agentNames), listRuns(db, id)]);
  return { campaign, ...parts, runs: runs.map((r) => ({ day: String(r.day), cycle: Number(r.cycle ?? 1), queued: Number(r.queued ?? 0), note: String(r.note ?? ''), createdAt: String(r.createdAt ?? '') })) };
}

/** Refuse a schedule that would put one agent in two windows at once. */
async function assertNoCollision(db: Db, c: Campaign): Promise<void> {
  if (c.status === 'ended') return;
  const mine = await campaignAgents(db, c);
  for (const other of await listCampaigns(db, false)) {
    if (other.id === c.id) continue;
    if (schedulesCollide(c, other, mine, await campaignAgents(db, other))) {
      throw new CampaignError(`Overlaps "${other.name}" (${other.windowStart}–${other.windowEnd}) for the same agents — shift the window or the dates`, 409);
    }
  }
}

function guardRegion(access: CampaignAccess, region: string): void {
  if (!canManageRegion(access, region)) throw new CampaignError(`You manage campaigns for ${access.regions.join(', ') || 'no region'} only`, 403);
}

export async function createCampaign(db: Db, body: any, access: CampaignAccess): Promise<Campaign> {
  const fields = normalizeCampaign(body);
  guardRegion(access, fields.region);
  const now = new Date().toISOString();
  const c: Campaign = { ...fields, id: crypto.randomUUID(), cycle: 1, createdBy: access.id, createdByName: access.name, updatedByName: access.name, createdAt: now, updatedAt: now };
  await assertAgents(db, c);
  await assertNoCollision(db, c);
  await saveCampaign(db, c);
  return c;
}

/** Explicit callers: the region's telecallers, its team leads, or a sales head. */
async function assertAgents(db: Db, c: Campaign): Promise<void> {
  if (c.agents.length === 0) {
    if ((await regionAgents(db, c.region)).length === 0) throw new CampaignError(`No telecaller is seated in ${c.region}`);
    return;
  }
  const allowed = new Set((await regionCallers(db, c.region)).map((a) => a.id));
  const stray = c.agents.filter((a) => !allowed.has(a));
  if (stray.length) throw new CampaignError(`Some callers are not telecallers or team leads of ${c.region}, nor a sales head`);
}

export async function updateCampaign(db: Db, id: string, body: any, access: CampaignAccess): Promise<Campaign> {
  const prev = await getCampaign(db, id);
  if (!prev) throw new CampaignError('Campaign not found', 404);
  guardRegion(access, prev.region);
  const fields = normalizeCampaign(body, prev);
  guardRegion(access, fields.region);
  if (fields.kind !== prev.kind) throw new CampaignError('A campaign keeps its type — create a new one instead');
  const next: Campaign = { ...prev, ...fields, updatedByName: access.name, updatedAt: new Date().toISOString() };
  await assertAgents(db, next);
  await assertNoCollision(db, next);
  // Agents, region or filters changed: rows already on phones belong to the old plan.
  if (next.region !== prev.region || JSON.stringify(next.agents) !== JSON.stringify(prev.agents)
    || JSON.stringify(next.clientTypes) !== JSON.stringify(prev.clientTypes) || next.status !== 'active') {
    await releaseCampaign(db, id);
    await dropRun(db, id, istDayOf(new Date()));
  }
  await saveCampaign(db, next);
  return next;
}

export async function setStatus(db: Db, id: string, status: CampaignStatus, access: CampaignAccess): Promise<Campaign> {
  const prev = await getCampaign(db, id);
  if (!prev) throw new CampaignError('Campaign not found', 404);
  guardRegion(access, prev.region);
  if (!['active', 'paused', 'ended'].includes(status)) throw new CampaignError('Unknown status');
  if (prev.status === 'ended') throw new CampaignError('An ended campaign cannot be restarted — create a new one');
  const next: Campaign = { ...prev, status, updatedByName: access.name, updatedAt: new Date().toISOString() };
  if (status === 'active') await assertNoCollision(db, next);
  else await releaseCampaign(db, id);
  await saveCampaign(db, next);
  return next;
}

/** Rebuild today's run: the next phone pull inside the window materialises it again. */
export async function rerunToday(db: Db, id: string, access: CampaignAccess): Promise<void> {
  const prev = await getCampaign(db, id);
  if (!prev) throw new CampaignError('Campaign not found', 404);
  guardRegion(access, prev.region);
  await dropRun(db, id, istDayOf(new Date()));
}

/** Form options: callers per region (telecallers, team leads, sales heads) + the book's client types. */
export async function options(db: Db): Promise<{ agents: Record<string, Caller[]>; clientTypes: string[] }> {
  const regions = ['R1', 'R2', 'R3', 'R4'];
  const lists = await Promise.all(regions.map((r) => regionCallers(db, r)));
  const types: any = await db.prepare(
    `SELECT customerTypeBase AS t, COUNT(*) AS n FROM core_customer
      WHERE (status IS NULL OR status <> 'DELETED') AND TRIM(COALESCE(customerTypeBase,'')) <> ''
      GROUP BY customerTypeBase ORDER BY n DESC`,
  ).all().catch(() => ({ results: [] }));
  return {
    agents: Object.fromEntries(regions.map((r, i) => [r, lists[i]])),
    clientTypes: ((types?.results ?? []) as any[]).map((r) => String(r.t)),
  };
}
