// modules/sales-organizations/pure.ts — the BU filter contract (sync, no io).
//
// Same shape as the region filter (modules/crm/region.ts): the API token is
// `all`, a row with no BU is `unmapped`, anything else is an exact code match.
// The business-unit view on ANY surface (dispatch floor, Sales dispatch, Quotes
// board, Analyzer) resolves through this one pair.
//
// mirror: founder-os_frontend/src/core-quote/queue.ts (guard sales-org)
export const ALL_ORGS_TOKEN = 'all';
export const UNMAPPED_ORG = 'unmapped';

/** Normalize a requested BU filter to the API contract. Comma-separated
 *  values become a canonical sorted list; 'all' wins when present. */
export function normalizeOrgFilter(v: unknown): string {
  const raw = String(v ?? '').trim();
  if (!raw) return ALL_ORGS_TOKEN;
  const tokens = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  if (!tokens.length) return ALL_ORGS_TOKEN;
  const out = new Set<string>();
  for (const t of tokens) {
    if (t.toLowerCase() === ALL_ORGS_TOKEN) return ALL_ORGS_TOKEN;
    if (t.toLowerCase() === UNMAPPED_ORG) out.add(UNMAPPED_ORG);
    else out.add(t);
  }
  if (!out.size) return ALL_ORGS_TOKEN;
  return [...out].sort().join(',');
}

/** Does a row's BU pass the viewer's filter? ('' on the row = unmapped.)
 *  A comma-separated list is a multi-select (any-of) filter. */
export function orgMatches(rowOrg: unknown, filter: unknown): boolean {
  const want = normalizeOrgFilter(filter);
  if (!want || want === ALL_ORGS_TOKEN) return true;
  const have = String(rowOrg ?? '').trim();
  return want.split(',').some((token) => (token === UNMAPPED_ORG ? have === '' : have === token));
}
