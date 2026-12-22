// segment-override.ts — historical per-ESTIMATE consumer/reseller pins.
//
// ClientSegment (client-segments-parts/io.ts) marks a whole CLIENT: every
// estimate of that name inherits it. A one-off deal (a mill buying through a
// trader) could once be pinned per estimate from the Controller's Re-home
// estimates section, stored in the SAME table under
// `clientKey = 'EST:<estimateId>'` / `matchKind = 'estimate'`.
//
// The Controller section and its write endpoint were retired 2026-12-22 (the
// work moved to Customer Master edits), so no new pins are written. Existing
// pins still load through loadSegmentOverrides into both readers: the
// Analyzer (`getEstimateSegments`) and the leaderboard (`segOf`), so history
// keeps counting the same way. classifyClients never reads the namespace.
import { getD1Database } from '../../shared/prisma-d1';
import { logger } from '../../shared/logger';
import type { ClientSegmentKind } from '../../automations/telecalling/client-segments-parts/types';
import { isValidSegment } from '../../automations/telecalling/client-segments-parts/pure';

const KEY_PREFIX = 'EST:';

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
