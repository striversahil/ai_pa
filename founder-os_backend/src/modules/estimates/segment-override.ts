// segment-override.ts — per-ESTIMATE consumer/reseller correction.
//
// ClientSegment (client-segments-parts/io.ts) marks a whole CLIENT: every
// estimate of that name inherits it. That is right for a client's type but
// wrong when one deal is a one-off (a mill buying through a trader, a trader
// buying for their own plant), so the sales head can pin ONE estimate's
// segment from the Controller without touching the client-wide decision.
//
// The row lives in the SAME ClientSegment table so clone/restore covers it:
// `clientKey = 'EST:<estimateId>'` (that namespace can never collide with a
// normalised client name), `matchKind = 'estimate'`. classifyClients never
// reads it — its reads are keyed by client name — so this is a separate,
// EXPLICIT lookup written into every classification map by annotateSegments.
// An override always wins over the client rule, and clearing it hands the
// estimate back to its client.
import { getD1Database } from '../../shared/prisma-d1';
import { logger } from '../../shared/logger';
import { cacheDelPrefix } from '../../shared/cache';
import { invalidateDerivedEstimateCaches } from '../../shared/estimates-cache';
import type { ClientSegmentKind } from '../../automations/telecalling/client-segments-parts/types';
import { isValidSegment, normalizeClientKey } from '../../automations/telecalling/client-segments-parts/pure';

const KEY_PREFIX = 'EST:';

export function overrideKey(estimateId: unknown): string {
  return `${KEY_PREFIX}${String(estimateId ?? '').trim()}`;
}

/** every stored per-estimate override, keyed by estimateId (fail-open). */
export async function loadSegmentOverrides(): Promise<Map<string, ClientSegmentKind>> {
  const out = new Map<string, ClientSegmentKind>();
  try {
    const db = getD1Database() as any;
    if (!db) return out;
    const res = await db.prepare(`SELECT clientKey, segment FROM ClientSegment WHERE clientKey LIKE '${KEY_PREFIX}%'`).all();
    for (const r of (res?.results ?? []) as any[]) {
      const id = String(r?.clientKey ?? '').slice(KEY_PREFIX.length);
      if (!id) continue;
      const seg = r?.segment;
      if (isValidSegment(seg) && seg) out.set(id, seg as ClientSegmentKind);
    }
  } catch (e: any) {
    logger.warn({ err: e?.message }, 'segment-override: read failed');
  }
  return out;
}

/** the estimate's own display label, so the Controller queue can name it. */
async function estimateName(estimateId: string): Promise<string> {
  try {
    const { prisma } = await import('../../shared/prisma');
    const row: any = await (prisma as any).estimate.findUnique({ where: { estimateId }, select: { customerName: true } });
    return String(row?.customerName ?? '');
  } catch {
    return '';
  }
}

export interface SetOverrideResult { estimateId: string; segment: ClientSegmentKind; cleared: boolean }

/** Pin one estimate's segment ('' clears it → the client's own decision applies). */
export async function setEstimateSegment(
  estimateId: unknown, segment: unknown, opts: { decidedBy?: string; decidedByName?: string },
): Promise<SetOverrideResult> {
  const id = String(estimateId ?? '').trim();
  if (!id) throw new Error('estimateId is required');
  if (!isValidSegment(segment)) throw new Error("segment must be 'consumer', 'reseller' or '' (clear)");
  const db = getD1Database() as any;
  if (!db) throw new Error('database not ready');
  const key = overrideKey(id);
  const iso = new Date().toISOString();
  if (!segment) {
    await db.prepare('DELETE FROM ClientSegment WHERE clientKey = ?').bind(key).run();
  } else {
    const displayName = (await estimateName(id)) || id;
    await db.prepare(
      `INSERT INTO ClientSegment (clientKey, displayName, segment, masterCustomerId, masterName, matchKind, decidedBy, decidedByName, createdAt, updatedAt)
       VALUES (?,?,?,'','','estimate',?,?,?,?)
       ON CONFLICT(clientKey) DO UPDATE SET displayName = excluded.displayName, segment = excluded.segment,
         matchKind = 'estimate', decidedBy = excluded.decidedBy, decidedByName = excluded.decidedByName, updatedAt = excluded.updatedAt`,
    ).bind(key, displayName, segment, String(opts.decidedBy ?? ''), String(opts.decidedByName ?? ''), iso, iso).run();
  }
  // Same two families the client-wide write busts: the leaderboard aggregation
  // reads classifyClients(), the Analyzer reads the zoho:segments map.
  await cacheDelPrefix('telecalling:dashboard:');
  await cacheDelPrefix('zoho:segments');
  await invalidateDerivedEstimateCaches().catch(() => undefined);
  return { estimateId: id, segment: segment as ClientSegmentKind, cleared: !segment };
}

/** Client key a client-wide mark would use for a name (so the queue can show it). */
export function clientKeyOf(customerName: unknown): string {
  return normalizeClientKey(customerName);
}