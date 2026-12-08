// ── Dialer campaigns: the queue switch (called on every phone pull) ─────────
// While a campaign's IST window is open on one of its run days, its agents'
// phones dial ONLY that campaign's rows (`DialerQueue.campaignId`). Outside
// every window they dial the manual-push queue (`campaignId = ''`).
//
// A campaign-day is materialised ONCE for all its agents, claimed through
// `DialerCampaignRun(campaignId, day)`. A number already waiting for that agent
// in the manual queue is BORROWED (campaignId set, batchId kept) and handed
// back when the window closes; fresh rows nobody reached are recalled so they
// never block a later push (one waiting row per agent per number). Retries and
// callbacks keep their campaign and come back on its next window.
import { getDebtorsTrackerData } from '../../automations/debtors-tracker/payload';
import { last10 } from '../dialer/pure';
import { masterIdsFor, masterPhonesFor, pickPaymentRows } from '../dialer/payment-followup';
import { agentForNumber, campaignBatchId, CAMPAIGN_BATCH_PREFIX, istDayOf, isLive } from './pure';
import { estimateCandidates, leadGenCandidates, type Candidate } from './select';
import { mapOpenEstimates } from '../client-link/estimates';
import { claimRun, dropRun, finishRun, listCampaigns, regionAgents, setCycle } from './store';
import { KIND_PURPOSE, type Campaign } from './types';

type Db = D1Database;

/** The agents a campaign dials through (explicit list, else the region's telecallers). */
export async function campaignAgents(db: Db, c: Campaign): Promise<string[]> {
  if (c.agents.length) return c.agents;
  return (await regionAgents(db, c.region)).map((a) => a.id);
}

/** Every campaign live right now, with its resolved agents. */
export async function liveCampaigns(db: Db, at = new Date()): Promise<Array<{ campaign: Campaign; agents: string[] }>> {
  const all = await listCampaigns(db, false);
  const live = all.filter((c) => isLive(c, at));
  return Promise.all(live.map(async (campaign) => ({ campaign, agents: await campaignAgents(db, campaign) })));
}

/** Agent id → live campaign id (an agent sits in at most one — collisions are refused at save). */
export async function liveCampaignByAgent(db: Db, at = new Date()): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const { campaign, agents } of await liveCampaigns(db, at)) {
    for (const a of agents) if (!out.has(a)) out.set(a, campaign.id);
  }
  return out;
}

/** Hand borrowed rows back and recall unreached fresh rows of every campaign except `keep`. */
async function releaseAgent(db: Db, telecallerId: string, keep: string, nowIso: string): Promise<void> {
  await db.batch([
    db.prepare(
      `UPDATE DialerQueue SET campaignId = '', purpose = 'lead', updatedAt = ?
        WHERE telecallerId = ? AND status = 'pending' AND campaignId <> '' AND campaignId <> ?
          AND batchId NOT LIKE '${CAMPAIGN_BATCH_PREFIX}%'`,
    ).bind(nowIso, telecallerId, keep),
    db.prepare(
      `UPDATE DialerQueue SET status = 'recalled', updatedAt = ?
        WHERE telecallerId = ? AND status = 'pending' AND campaignId <> '' AND campaignId <> ?
          AND batchId LIKE '${CAMPAIGN_BATCH_PREFIX}%' AND attempts = 0 AND source = 'push'`,
    ).bind(nowIso, telecallerId, keep),
  ]).catch((e) => console.error('campaign release failed', (e as Error)?.message ?? e));
}

/** Pause/end: take every waiting row of the campaign off the phones (borrowed rows go home). */
export async function releaseCampaign(db: Db, campaignId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.batch([
    db.prepare(
      `UPDATE DialerQueue SET campaignId = '', purpose = 'lead', updatedAt = ?
        WHERE campaignId = ? AND status = 'pending' AND batchId NOT LIKE '${CAMPAIGN_BATCH_PREFIX}%'`,
    ).bind(nowIso, campaignId),
    db.prepare(
      `UPDATE DialerQueue SET status = 'recalled', updatedAt = ? WHERE campaignId = ? AND status = 'pending'`,
    ).bind(nowIso, campaignId),
  ]);
}

interface Assigned extends Candidate { telecallerId: string }

async function candidatesFor(db: Db, c: Campaign, agents: string[], day: string): Promise<{ rows: Assigned[]; cycle: number; note: string }> {
  if (c.kind === 'lead_gen') {
    let cycle = c.cycle;
    let list = await leadGenCandidates(db, c);
    let note = '';
    if (list.length === 0) {
      // The whole list was covered: start the next pass from the top.
      cycle += 1;
      await setCycle(db, c.id, cycle);
      list = await leadGenCandidates(db, { ...c, cycle });
      note = `cycle ${cycle} started`;
    }
    const need = c.dailyQuota * agents.length;
    const rows = list.slice(0, need).map((cand, i) => ({ ...cand, telecallerId: agents[i % agents.length] }));
    if (list.length > 0 && list.length <= need) {
      // This run reaches the end of the list: the next run starts a new pass.
      await setCycle(db, c.id, cycle + 1);
      note = `${note ? `${note}; ` : ''}list covered — next run starts cycle ${cycle + 1}`;
    }
    return { rows, cycle, note };
  }
  if (c.kind === 'estimate') {
    // Link any estimate the last sync brought in before picking (no-op when none).
    await mapOpenEstimates(db).catch((e) => console.error('campaign estimate mapping failed', (e as Error)?.message ?? e));
    const list = await estimateCandidates(db, c);
    return { rows: list.map((cand) => ({ ...cand, telecallerId: agentForNumber(cand.mobile, agents) })), cycle: c.cycle, note: '' };
  }
  const data = await getDebtorsTrackerData();
  // A debtor row with no phone on the accounts sheet still has its Customer
  // Master account (PaymentCustomer.masterCustomerId): dial the master phone.
  const inRegion = (data.customers ?? []).filter((r) => String(r.region || '') === c.region && Number(r.grossDue ?? 0) > 0.005);
  const ids = await masterIdsFor(db, inRegion.map((r) => r.customerKey));
  const phoneless = [...new Set(inRegion.filter((r) => !last10(r.phone)).map((r) => ids.get(r.customerKey) ?? '').filter(Boolean))];
  const masterPhones = await masterPhonesFor(db, phoneless);
  const filled = inRegion.map((r) => (last10(r.phone) ? r : { ...r, phone: masterPhones.get(ids.get(r.customerKey) ?? '') ?? '' }));
  const picked = pickPaymentRows(filled, c.region, day);
  const rows: Assigned[] = [];
  for (const r of picked) {
    const mobile = last10(r.phone);
    if (!mobile) continue;
    rows.push({ customerId: ids.get(r.customerKey) ?? '', mobile: String(r.phone), name: String(r.customerName ?? ''), rank: 0, valuePaise: 0, telecallerId: agentForNumber(mobile, agents) });
  }
  return { rows, cycle: c.cycle, note: '' };
}

/** Put one campaign-day on its agents' queues. Returns rows placed. */
export async function materializeRun(db: Db, c: Campaign, agents: string[], at = new Date()): Promise<number> {
  const day = istDayOf(at);
  if (agents.length === 0) return 0;
  if (!(await claimRun(db, c.id, day, c.cycle))) return 0;
  try {
    const { rows, cycle, note } = await candidatesFor(db, c, agents, day);
    const pending: any = await db.prepare(
      `SELECT id, telecallerId, mobile FROM DialerQueue
        WHERE status = 'pending' AND campaignId = '' AND telecallerId IN (${agents.map(() => '?').join(',')})`,
    ).bind(...agents).all().catch(() => ({ results: [] }));
    const waiting = new Map<string, string>();
    for (const r of (pending?.results ?? []) as any[]) waiting.set(`${r.telecallerId}|${last10(r.mobile)}`, String(r.id));
    const nowIso = at.toISOString();
    const base = at.getTime() * 1000;
    const purpose = KIND_PURPOSE[c.kind];
    const batchId = campaignBatchId(c.id, cycle, day);
    const stmts = rows.map((r, i) => {
      const borrowed = waiting.get(`${r.telecallerId}|${last10(r.mobile)}`);
      return borrowed
        ? db.prepare(`UPDATE DialerQueue SET campaignId = ?, purpose = ?, dueAt = ?, position = ?, updatedAt = ? WHERE id = ? AND status = 'pending'`)
          .bind(c.id, purpose, nowIso, base + i, nowIso, borrowed)
        : db.prepare(
          `INSERT OR IGNORE INTO DialerQueue(id, telecallerId, customerId, mobile, name, batchId, source, status, attempts, dueAt, position, purpose, campaignId, createdAt, updatedAt)
           VALUES(?,?,?,?,?,?,'push','pending',0,?,?,?,?,?,?)`,
        ).bind(crypto.randomUUID(), r.telecallerId, r.customerId, r.mobile, r.name, batchId, nowIso, base + i, purpose, c.id, nowIso, nowIso);
    });
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    await finishRun(db, c.id, day, cycle, rows.length, note);
    return rows.length;
  } catch (e) {
    // Unclaim so the next pull retries instead of leaving the day empty.
    await dropRun(db, c.id, day).catch(() => undefined);
    console.error('campaign run failed', c.id, (e as Error)?.message ?? e);
    return 0;
  }
}

/**
 * The queue one agent dials this minute: the live campaign's id, or '' for the
 * manual-push queue. Side effects: materialises today's run on first pull and
 * releases rows of campaigns that are no longer live for this agent.
 */
export async function ensureCampaignMode(db: Db, telecallerId: string, at = new Date()): Promise<string> {
  const live = await liveCampaigns(db, at).catch(() => []);
  const mine = live.find((l) => l.agents.includes(telecallerId));
  await releaseAgent(db, telecallerId, mine?.campaign.id ?? '', at.toISOString());
  if (!mine) return '';
  await materializeRun(db, mine.campaign, mine.agents, at);
  return mine.campaign.id;
}

/** Not-connected tries a campaign row gets before it is dropped (null = the dialer default). */
export async function campaignAttemptCap(db: Db, campaignId: string): Promise<number | null> {
  if (!campaignId) return null;
  const r: any = await db.prepare('SELECT maxDisconnects FROM DialerCampaign WHERE id = ? LIMIT 1').bind(campaignId).first().catch(() => null);
  return r ? Number(r.maxDisconnects ?? 3) : null;
}
