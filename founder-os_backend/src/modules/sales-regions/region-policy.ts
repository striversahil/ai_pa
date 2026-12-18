// ─────────────────────────────────────────────────────────────────────────────
// modules/sales-regions/region-policy.ts — the ONE customer state/district → R1–R4 rule.
//
// Founder decision (2026-12-17): a quotation/estimate/sales-order region is
// the region of its linked Customer Master row, resolved from the client's
// state against the live sales region catalog (`SalesRegion.states`,
// editable by the Sales Controller). The route-synced district
// (`core_customer.district`) is the only canonical district; Zoho city values
// are not a region source. Blank / unrecognised state → '' (Unmapped) — never
// guessed.
//
// Pure + sync: the Worker, the backfill script and guards import this file.
// ─────────────────────────────────────────────────────────────────────────────
import { districtLookupKey } from '../campaigns/route';

export interface RegionCatalogRow {
  code: string;
  states: string[];
  districts?: string[];
  active?: boolean;
}

/** States the catalog lumps under its single "Northeast States" entry. */
export const NORTHEAST_STATES: readonly string[] = [
  'Arunachal Pradesh', 'Assam', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Sikkim', 'Tripura',
];

/** Common alternate spellings in the customer book (normalised keys). */
const STATE_ALIASES: Record<string, string> = {
  orissa: 'odisha',
  pondicherry: 'puducherry',
  uttaranchal: 'uttarakhand',
  'jammu kashmir': 'jammu and kashmir',
  'j and k': 'jammu and kashmir',
  'j k': 'jammu and kashmir',
  'north east': 'northeast states',
  'northeast': 'northeast states',
  'north eastern': 'northeast states',
};

/** Lower-case, `&` → `and`, punctuation → spaces, collapse whitespace. */
export function normalizeRegionState(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalStateKey(raw: unknown): string {
  const key = normalizeRegionState(raw);
  if (!key) return '';
  return STATE_ALIASES[key] ?? key;
}

const NE_KEYS = new Set(NORTHEAST_STATES.map((s) => canonicalStateKey(s)));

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
      if (entryKey === 'northeast states' && NE_KEYS.has(key)) return code;
    }
  }
  return '';
}


/** ISO country values that mean the domestic Indian book. */
export function isDomesticCountry(country: unknown): boolean {
  const key = String(country ?? '').trim().toLowerCase();
  return key === '' || key === 'india' || key === 'in' || key === 'bharat';
}

/** Region code for one district against the live ordered district lists. */
export function regionForCustomerDistrict(district: unknown, catalog: readonly RegionCatalogRow[]): string {
  const key = districtLookupKey(district);
  if (!key) return '';
  for (const row of catalog ?? []) {
    if (row?.active === false) continue;
    const code = String(row?.code ?? '').trim().toUpperCase();
    if (!/^R[1-4]$/.test(code)) continue;
    const districts = Array.isArray(row?.districts) ? row.districts : [];
    if (districts.some((entry) => districtLookupKey(entry) === key)) return code;
  }
  return '';
}

/** ONE customer region rule: domestic → district; non-domestic → state. */
export function regionForCustomer(
  customer: { country?: unknown; state?: unknown; district?: unknown },
  catalog: readonly RegionCatalogRow[],
): string {
  if (isDomesticCountry(customer?.country)) return regionForCustomerDistrict(customer?.district, catalog);
  return regionForCustomerState(customer?.state, catalog);
}
