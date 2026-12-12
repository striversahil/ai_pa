// locations.ts — Customer Master location vocabulary for the form pickers.
//
// mirror: founder-os_backend/src/modules/master-data/locations.ts (same
// states/cities contract). The HTTP read lives in api.ts like every domain
// call; this file owns the option-merge rules components share.
import { stateOptionsForCountry } from "./countries";

export interface LocationOptions {
  states: string[];
  cities: string[];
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

/** City choices: the live book's values plus the record's current city when
 *  the book no longer carries it (a rename/import must not blank the row). */
export function mergeCityOptions(live: string[], current = ""): string[] {
  const byKey = new Map<string, string>();
  for (const raw of [...live, current]) {
    const value = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, value);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

export const EMPTY_LOCATION_OPTIONS: LocationOptions = { states: [], cities: [] };
