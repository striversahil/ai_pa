// core-quote/neighbors.ts — previous/next quote inside the SAME filtered and
// sorted list the Quotes board is showing (across all pages, not just the
// loaded 50-row page). The drawer uses this for its Previous / Next buttons.
import { filterQuoteMeta, sortQuoteMeta } from './facets';
import { loadQuoteMeta } from './meta';
import type { ListFilters } from './query';

export interface QuoteNeighbors {
  prevId: string;
  nextId: string;
  /** 1-based position of the current quote in the filtered list (0 = not in it). */
  index: number;
  total: number;
}

export async function quoteNeighbors(
  d1: any, f: ListFilters, q: string, currentId: string,
): Promise<QuoteNeighbors> {
  const meta = await loadQuoteMeta(d1, f, q);
  const rows = sortQuoteMeta(filterQuoteMeta(meta, f), f.sort ?? '');
  const i = rows.findIndex((r) => r.id === currentId);
  return {
    prevId: i > 0 ? rows[i - 1].id : '',
    nextId: i >= 0 && i < rows.length - 1 ? rows[i + 1].id : '',
    index: i >= 0 ? i + 1 : 0,
    total: rows.length,
  };
}
