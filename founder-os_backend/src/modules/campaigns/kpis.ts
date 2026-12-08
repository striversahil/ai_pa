// ── Dialer campaigns: KPIs (read-only aggregates) ───────────────────────────
// Queue side = DialerQueue rows carrying the campaign id (queued / waiting /
// done / dropped after the disconnect limit / recalled). Call side = DeviceCall
// rows whose queueId points at one of those rows; "connected" follows the
// Controller's disposition flags, everything else disposed is a disconnect.
import type { DialerConfig } from '../dialer/types';
import { CAMPAIGN_BATCH_PREFIX } from './pure';
import type { Campaign, CampaignDetail, CampaignKpis } from './types';

type Db = D1Database;

const n = (v: unknown): number => Number(v ?? 0) || 0;

function connectedKeys(cfg: DialerConfig): { connected: string[]; callback: string[] } {
  return {
    connected: cfg.dispositions.filter((d) => d.connected).map((d) => d.key),
    callback: cfg.dispositions.filter((d) => d.callback).map((d) => d.key),
  };
}

const inList = (keys: string[]): string => (keys.length ? keys.map((k) => `'${k.replace(/'/g, '')}'`).join(',') : "''");

function callAgg(cfg: DialerConfig): string {
  const { connected, callback } = connectedKeys(cfg);
  return `COUNT(d.idempotencyKey) AS calls,
    SUM(CASE WHEN d.disposition IN (${inList(connected)}) THEN 1 ELSE 0 END) AS connected,
    SUM(CASE WHEN d.disposition <> '' AND d.disposition IS NOT NULL AND d.disposition NOT IN (${inList(connected)}) THEN 1 ELSE 0 END) AS disconnects,
    SUM(CASE WHEN d.disposition IN (${inList(callback)}) THEN 1 ELSE 0 END) AS callbacks,
    SUM(COALESCE(d.durationSec, 0)) AS talkSec`;
}

const QUEUE_AGG = `COUNT(*) AS queued,
  SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
  SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
  SUM(CASE WHEN status = 'unreachable' THEN 1 ELSE 0 END) AS dropped,
  SUM(CASE WHEN status = 'recalled' THEN 1 ELSE 0 END) AS recalled`;

/** KPIs for every campaign in one pass (the list view). */
export async function kpisFor(db: Db, cfg: DialerConfig, campaigns: Campaign[]): Promise<Map<string, CampaignKpis>> {
  const out = new Map<string, CampaignKpis>();
  if (campaigns.length === 0) return out;
  const ids = campaigns.map((c) => c.id);
  const marks = ids.map(() => '?').join(',');
  const [queue, calls, runs]: any[] = await Promise.all([
    db.prepare(`SELECT campaignId, ${QUEUE_AGG} FROM DialerQueue WHERE campaignId IN (${marks}) GROUP BY campaignId`).bind(...ids).all(),
    db.prepare(`SELECT q.campaignId, ${callAgg(cfg)} FROM DeviceCall d JOIN DialerQueue q ON q.id = d.queueId
      WHERE q.campaignId IN (${marks}) GROUP BY q.campaignId`).bind(...ids).all(),
    db.prepare(`SELECT campaignId, MAX(day) AS lastRunDay FROM DialerCampaignRun WHERE campaignId IN (${marks}) GROUP BY campaignId`).bind(...ids).all(),
  ].map((p) => p.catch(() => ({ results: [] }))));
  const byId = (res: any) => new Map(((res?.results ?? []) as any[]).map((r) => [String(r.campaignId), r]));
  const q = byId(queue), k = byId(calls), r = byId(runs);
  for (const c of campaigns) {
    const qa: any = q.get(c.id) ?? {}, ka: any = k.get(c.id) ?? {}, ra: any = r.get(c.id) ?? {};
    out.set(c.id, {
      queued: n(qa.queued), pending: n(qa.pending), done: n(qa.done), dropped: n(qa.dropped), recalled: n(qa.recalled),
      calls: n(ka.calls), connected: n(ka.connected), disconnects: n(ka.disconnects), callbacks: n(ka.callbacks), talkSec: n(ka.talkSec),
      covered: 0, listSize: 0, lastRunDay: ra.lastRunDay ? String(ra.lastRunDay) : null,
    });
  }
  return out;
}

/** Lead Generation coverage: clients reached this cycle / clients the filters select. */
export async function coverage(db: Db, c: Campaign, zone: string): Promise<{ covered: number; listSize: number }> {
  const types = c.clientTypes;
  const typeSql = types.length ? `AND customerTypeBase IN (${types.map(() => '?').join(',')})` : '';
  const [size, covered]: any[] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n FROM core_customer WHERE (status IS NULL OR status <> 'DELETED') AND zone = ?
      AND TRIM(COALESCE(phonesJson,'')) NOT IN ('', '[]') ${typeSql}`).bind(zone, ...types).first(),
    db.prepare(`SELECT COUNT(DISTINCT customerId) AS n FROM DialerQueue WHERE campaignId = ? AND batchId LIKE ? AND status <> 'recalled'`)
      .bind(c.id, `${CAMPAIGN_BATCH_PREFIX}${c.id}:${c.cycle}:%`).first(),
  ].map((p) => p.catch(() => null)));
  return { covered: n(covered?.n), listSize: n(size?.n) };
}

/** Per-agent, per-day and per-disposition breakdowns for one campaign. */
export async function breakdowns(db: Db, cfg: DialerConfig, id: string, names: Record<string, string>): Promise<Omit<CampaignDetail, 'campaign' | 'runs'>> {
  const [agentQ, agentC, dayQ, dayC, disp]: any[] = await Promise.all([
    db.prepare(`SELECT telecallerId, ${QUEUE_AGG} FROM DialerQueue WHERE campaignId = ? GROUP BY telecallerId`).bind(id).all(),
    db.prepare(`SELECT q.telecallerId, ${callAgg(cfg)} FROM DeviceCall d JOIN DialerQueue q ON q.id = d.queueId
      WHERE q.campaignId = ? GROUP BY q.telecallerId`).bind(id).all(),
    db.prepare(`SELECT day, queued FROM DialerCampaignRun WHERE campaignId = ? ORDER BY day DESC LIMIT 30`).bind(id).all(),
    db.prepare(`SELECT d.day, ${callAgg(cfg)} FROM DeviceCall d JOIN DialerQueue q ON q.id = d.queueId
      WHERE q.campaignId = ? GROUP BY d.day ORDER BY d.day DESC LIMIT 30`).bind(id).all(),
    db.prepare(`SELECT d.disposition, COUNT(*) AS calls FROM DeviceCall d JOIN DialerQueue q ON q.id = d.queueId
      WHERE q.campaignId = ? AND COALESCE(d.disposition, '') <> '' GROUP BY d.disposition ORDER BY calls DESC`).bind(id).all(),
  ].map((p) => p.catch(() => ({ results: [] }))));
  const rows = (res: any): any[] => (res?.results ?? []) as any[];
  const callsByAgent = new Map(rows(agentC).map((r) => [String(r.telecallerId), r]));
  const agentIds = new Set([...rows(agentQ).map((r) => String(r.telecallerId)), ...callsByAgent.keys()]);
  const queueByAgent = new Map(rows(agentQ).map((r) => [String(r.telecallerId), r]));
  const byAgent = [...agentIds].map((tid) => {
    const qa: any = queueByAgent.get(tid) ?? {}, ka: any = callsByAgent.get(tid) ?? {};
    return { telecallerId: tid, name: names[tid] ?? tid, queued: n(qa.queued), pending: n(qa.pending), calls: n(ka.calls),
      connected: n(ka.connected), disconnects: n(ka.disconnects), talkSec: n(ka.talkSec) };
  }).sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
  const callsByDay = new Map(rows(dayC).map((r) => [String(r.day), r]));
  const days = new Set([...rows(dayQ).map((r) => String(r.day)), ...callsByDay.keys()]);
  const queuedByDay = new Map(rows(dayQ).map((r) => [String(r.day), n(r.queued)]));
  const byDay = [...days].sort().reverse().slice(0, 30).map((day) => {
    const ka: any = callsByDay.get(day) ?? {};
    return { day, queued: queuedByDay.get(day) ?? 0, calls: n(ka.calls), connected: n(ka.connected), disconnects: n(ka.disconnects) };
  });
  const byDisposition = rows(disp).map((r) => {
    const d = cfg.dispositions.find((x) => x.key === String(r.disposition));
    return { disposition: String(r.disposition), label: d?.label ?? String(r.disposition), calls: n(r.calls), connected: !!d?.connected };
  });
  return { byAgent, byDay, byDisposition };
}
