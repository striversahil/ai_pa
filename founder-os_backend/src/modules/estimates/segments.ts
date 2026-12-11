// segments.ts — per-estimate consumer/reseller classification for the Analyzer.
//
// The Analyzer scope bar filters to end-consumer vs reseller vs unclassified
// using the SAME resolution as the leaderboard (rules + sales-head manual
// overrides + Customer-Master exact match via classifyClients — never guessed),
// with one addition: an estimate the sales head pinned individually
// (segment-override.ts) always wins over its client's decision.
// Served as a per-estimateId map so the client needs no normalization mirror.
//
// KV-cached (30-min TTL, same as the estimates payload); segment writes bust
// it alongside the telecalling dashboard cache (client-segments-parts/io.ts,
// segment-override.ts).
import { prisma } from '../../shared/prisma';
import { cached } from '../../shared/cache';
import { classifyClients } from '../../automations/telecalling/client-segments-parts/io';
import type { ClientClass } from '../../automations/telecalling/client-segments-parts/types';
import { normalizeClientKey } from '../../automations/telecalling/client-segments-parts/pure';
import { loadSegmentOverrides } from './segment-override';

export type EstimateSegment = 'consumer' | 'reseller' | '';

/** Overlay the per-estimate pins onto a classification map (in place).
 *  Shared by the Analyzer payload and the leaderboard annotation so both
 *  read the same decision — never a second resolution rule. */
export function applySegmentKind(
  cls: ClientClass,
  pinned: 'consumer' | 'reseller' | '' | undefined,
): { segment: EstimateSegment; source: 'manual' | 'auto' | 'none' } {
  if (pinned) return { segment: pinned, source: 'manual' };
  return { segment: (cls?.segment ?? '') as EstimateSegment, source: (cls?.source ?? 'none') as 'manual' | 'auto' | 'none' };
}

export async function getEstimateSegments(): Promise<Record<string, EstimateSegment>> {
  return cached<Record<string, EstimateSegment>>('zoho:segments', 30 * 60 * 1000, async () => {
    const db = prisma as any;
    const [rows, pinned] = await Promise.all([
      db.estimate.findMany({ select: { estimateId: true, customerName: true } }).catch(() => []) as Promise<any[]>,
      loadSegmentOverrides(),
    ]);
    const names = [...new Set((rows ?? []).map((r) => String(r?.customerName ?? '')).filter(Boolean))];
    const cls = names.length > 0 ? await classifyClients(names).catch(() => new Map<string, ClientClass>()) : new Map<string, ClientClass>();
    const out: Record<string, EstimateSegment> = {};
    for (const r of rows ?? []) {
      const id = String((r as any)?.estimateId);
      const hit = cls.get(normalizeClientKey((r as any)?.customerName));
      out[id] = applySegmentKind(hit as ClientClass, pinned.get(id)).segment;
    }
    return out;
  });
}