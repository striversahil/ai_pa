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

/** Normalize a requested BU filter to the API contract. */
export function normalizeOrgFilter(v: unknown): string {
  const raw = String(v ?? '').trim();
  if (!raw || raw.toLowerCase() === ALL_ORGS_TOKEN) return ALL_ORGS_TOKEN;
  if (raw.toLowerCase() === UNMAPPED_ORG) return UNMAPPED_ORG;
  return raw;
}

/** Does a row's BU pass the viewer's filter? ('' on the row = unmapped.) */
export function orgMatches(rowOrg: unknown, filter: unknown): boolean {
  const want = String(filter ?? '').trim();
  if (!want || want === ALL_ORGS_TOKEN) return true;
  const have = String(rowOrg ?? '').trim();
  if (want === UNMAPPED_ORG) return have === '';
  return have === want;
}
