// ─────────────────────────────────────────────────────────────────────────────
// modules/sales-regions/region-policy.ts — the ONE customer state/district → R1–R4 rule.
//
// Founder decision (2026-12-17): a quotation/estimate/sales-order region is
// the region of its linked Customer Master row, resolved from the client's
// state/district against the live sales region catalog (`SalesRegion.states` /
// `districts`, editable by the Sales Controller).
//
// Founder decision 2026-12-18: the pasted India geography catalog (mig 0260)
// resolves domestic clients when the district sequence has no match. A state
// that belongs to ONE region falls back to that region even with no district;
// a shared state (Maharashtra, Uttar Pradesh) still needs its city hub or
// pincode. Unmatched / blank / inactive → '' (Unmapped), never guessed.
//
// Pure + sync: the Worker, the backfill script and guards import this file.
// ─────────────────────────────────────────────────────────────────────────────
import { districtLookupKey } from '../campaigns/route';
import { canonicalStateKey, isNortheastState, normalizeRegionState, NORTHEAST_STATES } from './state-key';
import { geoIndexFor, resolveGeoRegion } from './geography-index';
import type { GeoIndex, GeoStateRecord } from './geography-parse';

export { normalizeRegionState, NORTHEAST_STATES };

export interface RegionCatalogRow {
  code: string;
  states: string[];
  districts?: string[];
  active?: boolean;
}

/** Region code (R1–R4) of one client state, matched against active catalog rows. */
export function regionForCustomerState(state: unknown, catalog: readonly RegionCatalogRow[]): string {
  const key = canonicalStateKey(state);
  if (!key) return '';
  for (const row of catalog ?? []) {
    if (row?.active === false) continue;
    const code = String(row?.code ?? '').trim().toUpperCase();
    if (!/^R[1-4]$/.test(code)) continue;
    const states = Array.isArray(row?.states) ? row.states : [];
    for (const entry of states) {
      const entryKey = canonicalStateKey(entry);
      if (!entryKey) continue;
      if (entryKey === key) return code;
      // The catalog's single "Northeast States" entry covers its members.
      if (entryKey === 'northeast states' && isNortheastState(key)) return code;
    }
  }
  return '';
}

/** ISO country values that mean the domestic Indian book. */
export function isDomesticCountry(country: unknown): boolean {
  const key = String(country ?? '').trim().toLowerCase();
  return key === '' || key === 'india' || key === 'in' || key === 'bharat';
}

/** Every active region whose district list contains this district. */
export function regionCodesForCustomerDistrict(district: unknown, catalog: readonly RegionCatalogRow[]): string[] {
  const key = districtLookupKey(district);
  if (!key) return [];
  const out: string[] = [];
  for (const row of catalog ?? []) {
    if (row?.active === false) continue;
    const code = String(row?.code ?? '').trim().toUpperCase();
    if (!/^R[1-4]$/.test(code)) continue;
    const districts = Array.isArray(row?.districts) ? row.districts : [];
    if (districts.some((entry) => districtLookupKey(entry) === key) && !out.includes(code)) out.push(code);
  }
  return out;
}

/** Region code for one district against the live ordered district lists. */
export function regionForCustomerDistrict(district: unknown, catalog: readonly RegionCatalogRow[]): string {
  return regionCodesForCustomerDistrict(district, catalog)[0] ?? '';
}

function activeRegion(code: string, catalog: readonly RegionCatalogRow[]): string {
  const normalized = String(code ?? '').trim().toUpperCase();
  if (!/^R[1-4]$/.test(normalized)) return '';
  for (const row of catalog ?? []) {
    if (String(row?.code ?? '').trim().toUpperCase() !== normalized) continue;
    return row?.active === false ? '' : normalized;
  }
  return '';
}

/** ONE customer region rule: domestic → district / geography map; non-domestic → state. */
export function regionForCustomer(
  customer: { country?: unknown; state?: unknown; district?: unknown; pincode?: unknown },
  catalog: readonly RegionCatalogRow[],
  geography?: GeoIndex | readonly GeoStateRecord[],
): string {
  if (isDomesticCountry(customer?.country)) {
    const matches = regionCodesForCustomerDistrict(customer?.district, catalog);
    if (matches.length === 1) return matches[0];
    if (geography) {
      const index = Array.isArray(geography) ? geoIndexFor(geography as readonly GeoStateRecord[]) : geography as GeoIndex;
      const hit = resolveGeoRegion(index, customer);
      if (matches.length > 1) {
        return hit.region && matches.includes(hit.region) ? activeRegion(hit.region, catalog) : '';
      }
      if (hit.region) return activeRegion(hit.region, catalog);
    }
    return '';
  }
  return regionForCustomerState(customer?.state, catalog);
}
