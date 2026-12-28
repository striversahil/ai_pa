// core-quote/segments.ts — consumer/reseller classification for quotes.
//
// ONE rule shared with the leaderboard/Analyzer: an estimate's segment is
// ClientTypeRule classification of the linked Customer-Master client type
// (Reseller wins for multi-type clients) with any per-estimate pin on top.
// Quotes mirror themselves onto an Estimate row, so the quote segment is the
// segment of `mirrorEstimateId(quote)`. New quotes missing from the cached
// estimate map are classified here with the same `classifyClients` helper.
import { getEstimateSegments, applySegmentKind } from '../estimates/segments';
import { classifyClients } from '../../automations/telecalling/client-segments-parts/io';
import { normalizeClientKey } from '../../automations/telecalling/client-segments-parts/pure';
import type { ClientClass } from '../../automations/telecalling/client-segments-parts/types';
import { loadSegmentOverrides } from '../estimates/segment-override';
import { mirrorEstimateId } from './estimate-mirror';
import type { QuoteSegment } from './types';

export interface QuoteSegmentRow {
  id: string;
  clientName?: string | null;
  zohoEstimateId?: string | null;
}

/** Quote id → consumer | reseller | ''. Never guessed: unmatched = ''. */
export async function resolveQuoteSegments(rows: QuoteSegmentRow[]): Promise<Map<string, QuoteSegment>> {
  const out = new Map<string, QuoteSegment>();
  if (!rows.length) return out;
  const estimateSegs = await getEstimateSegments().catch(() => ({}) as Record<string, QuoteSegment>);
  const missing: Array<{ row: QuoteSegmentRow; estId: string }> = [];
  for (const row of rows) {
    const id = String(row.id ?? '');
    if (!id) continue;
    const estId = mirrorEstimateId({ id, zohoEstimateId: String(row.zohoEstimateId ?? '') });
    if (Object.prototype.hasOwnProperty.call(estimateSegs, estId)) {
      out.set(id, (estimateSegs[estId] ?? '') as QuoteSegment);
    } else {
      missing.push({ row, estId });
    }
  }
  if (!missing.length) return out;
  // A freshly created quote can be newer than the 30-min estimate map; classify
  // just those rows with the same rules + pin overlay.
  const names = [...new Set(missing.map((m) => String(m.row.clientName ?? '')).filter(Boolean))];
  const [cls, pins] = await Promise.all([
    names.length ? classifyClients(names).catch(() => new Map<string, ClientClass>()) : Promise.resolve(new Map<string, ClientClass>()),
    loadSegmentOverrides().catch(() => new Map<string, QuoteSegment>()),
  ]);
  for (const { row, estId } of missing) {
    const id = String(row.id);
    const hit = cls.get(normalizeClientKey(row.clientName));
    out.set(id, applySegmentKind(hit as ClientClass, pins.get(estId)).segment);
  }
  return out;
}
