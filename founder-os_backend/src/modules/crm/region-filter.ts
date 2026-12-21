// crm/region-filter.ts — the region filter contract (sync, no I/O).
//
// Comma-separated values are a multi-select (any-of) filter; 'all'/'' means
// everything and 'unmapped' means the empty region. Kept separate from
// region.ts so the filter is testable without the Zoho estimate index.
export const ALL_REGIONS_TOKEN = 'all';
export const UNMAPPED_REGION = '';

/** Does this order's region pass the viewer's region filter? */
export function regionMatches(orderRegion: unknown, filter: unknown): boolean {
  const want = normalizeRegionFilter(filter);
  if (!want || want === ALL_REGIONS_TOKEN) return true;
  const have = String(orderRegion ?? '').trim();
  return want.split(',').some((token) => (token === 'unmapped' ? have === UNMAPPED_REGION : have === token));
}

/** Normalize a requested region filter to the API contract. Comma-separated
 *  values become a canonical sorted list; 'all' wins when present. */
export function normalizeRegionFilter(v: unknown): string {
  const raw = String(v ?? '').trim();
  if (!raw) return ALL_REGIONS_TOKEN;
  const tokens = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  if (!tokens.length) return ALL_REGIONS_TOKEN;
  const out = new Set<string>();
  for (const t of tokens) {
    if (t.toLowerCase() === ALL_REGIONS_TOKEN) return ALL_REGIONS_TOKEN;
    if (t.toLowerCase() === 'unmapped') out.add('unmapped');
    else out.add(t.toUpperCase());
  }
  if (!out.size) return ALL_REGIONS_TOKEN;
  return [...out].sort().join(',');
}