// core-quote/segments.ts — consumer/reseller classification for quotes.
//
// ONE rule shared with the leaderboard/Analyzer: an estimate's segment is
// ClientTypeRule classification of the linked Customer-Master client type
// (Reseller wins for multi-type clients) with any per-estimate pin on top.
// Quotes mirror themselves onto an Estimate row, so the quote segment is the
// segment of `mirrorEstimateId(quote)`, even before its Estimate is written.
import { getEstimateClassifications } from '../estimates/segments';
import { mirrorEstimateId } from './estimate-mirror';
import type { QuoteSegment } from './types';

export interface QuoteSegmentRow {
  id: string;
  zohoEstimateId?: string | null;
}

/** Quote id → consumer | reseller | ''. Never guessed: unmatched = ''. */
export async function resolveQuoteSegments(rows: QuoteSegmentRow[]): Promise<Map<string, QuoteSegment>> {
  const out = new Map<string, QuoteSegment>();
  if (!rows.length) return out;
  const mirrors = new Map<string, string>();
  for (const row of rows) {
    const id = String(row.id ?? '');
    if (!id) continue;
    const estId = mirrorEstimateId({ id, zohoEstimateId: String(row.zohoEstimateId ?? '') });
    mirrors.set(id, estId);
  }
  const classes = await getEstimateClassifications([...mirrors.values()]);
  for (const [id, estId] of mirrors) out.set(id, classes[estId]?.segment ?? '');
  return out;
}
