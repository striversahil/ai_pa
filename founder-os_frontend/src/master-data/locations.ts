// locations.ts — Customer Master location vocabulary for the form pickers.
//
// mirror: founder-os_backend/src/modules/master-data/locations.ts (same
// states/districts contract — route-synced district is the only district).
import { stateOptionsForCountry } from "./countries";

export interface LocationOptions {
  states: string[];
  districts: string[];
}

/** State choices: the curated country vocabulary first (clean casing), then
 *  any live spelling the book carries, then the record's own value so an
 *  existing row never loses its state. Case-insensitive dedupe. */
export function mergeStateOptions(country: string, live: string[], current = ""): string[] {
  const byKey = new Map<string, string>();
  for (const raw of [...stateOptionsForCountry(country), ...live, current]) {
    const value = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, value);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

/** District choices: the live book's route-synced districts plus the record's
 *  current district when the book no longer carries it (a rename/import must
 *  not blank the row). */
export function mergeDistrictOptions(live: string[], current = ""): string[] {
  const byKey = new Map<string, string>();
  for (const raw of [...live, current]) {
    const value = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, value);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

export const EMPTY_LOCATION_OPTIONS: LocationOptions = { states: [], districts: [] };
