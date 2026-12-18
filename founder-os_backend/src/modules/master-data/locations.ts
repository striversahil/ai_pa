// locations.ts — the Customer Master's location vocabulary for forms.
//
// State and district are selection fields. The book itself is the vocabulary:
// states are the distinct `state` values of a country, districts are the
// distinct route-synced `district` values of a state — never a hardcoded list
// and never the legacy Zoho city columns. One cached read serves every picker;
// master-data writes bust the prefix with the summaries.
import { cached } from '../../shared/cache';
import { LIVE_WHERE, masterDb } from './store';

export const LOCATIONS_PREFIX = 'master:locations:v1:';
const LOCATIONS_TTL_MS = 5 * 60 * 1000;

/** Route-synced district column (the only canonical district). */
const DISTRICT_SQL = `TRIM("district")`;

export interface LocationOptions {
  /** Distinct states/provinces of the chosen country (all countries when ''). */
  states: string[];
  /** Distinct route-synced districts of the chosen state (empty until one is chosen). */
  districts: string[];
}

/** Case-insensitive dedupe, keeping the most frequent spelling (the book can
 *  carry `Karnataka` and `karnataka`; one option must not appear twice). */
function distinctPlaces(rows: any[]): string[] {
  const byKey = new Map<string, { value: string; count: number }>();
  for (const row of rows) {
    const value = String(row?.v ?? '').replace(/\s+/g, ' ').trim();
    if (!value) continue;
    const key = value.toLowerCase();
    const count = Number(row?.n) || 0;
    const prev = byKey.get(key);
    if (!prev || count > prev.count) byKey.set(key, { value, count });
  }
  return [...byKey.values()]
    .map((entry) => entry.value)
    .sort((a, b) => a.localeCompare(b));
}

export async function getLocationOptions(country: string, state: string): Promise<LocationOptions> {
  const countryKey = country.trim();
  const stateKey = state.trim();
  return cached(`${LOCATIONS_PREFIX}${countryKey}|${stateKey}`, LOCATIONS_TTL_MS, async () => {
    const db = masterDb();
    if (!db) return { states: [], districts: [] };
    const statesStmt = countryKey
      ? db.prepare(
          `SELECT TRIM("state") AS v, COUNT(*) AS n FROM core_customer
            WHERE ${LIVE_WHERE} AND TRIM("country") = ? AND TRIM("state") <> ''
            GROUP BY TRIM("state")`,
        ).bind(countryKey)
      : db.prepare(
          `SELECT TRIM("state") AS v, COUNT(*) AS n FROM core_customer
            WHERE ${LIVE_WHERE} AND TRIM("state") <> ''
            GROUP BY TRIM("state")`,
        );
    // A city belongs to one state: no state → no city list (the pickers stay
    // disabled until the parent is chosen, exactly like the filter panel).
    const citiesStmt = stateKey
      ? db.prepare(
          `SELECT ${DISTRICT_SQL} AS v, COUNT(*) AS n FROM core_customer
            WHERE ${LIVE_WHERE} AND TRIM("state") = ?${
              countryKey ? ' AND TRIM("country") = ?' : ''
            } AND ${DISTRICT_SQL} <> ''
            GROUP BY ${DISTRICT_SQL}`,
        ).bind(...(countryKey ? [stateKey, countryKey] : [stateKey]))
      : null;
    const [statesRes, citiesRes] = await Promise.all([
      statesStmt.all(),
      citiesStmt ? citiesStmt.all() : Promise.resolve({ results: [] }),
    ]);
    return {
      states: distinctPlaces((statesRes?.results ?? []) as any[]),
      districts: distinctPlaces((citiesRes?.results ?? []) as any[]),
    };
  });
}
