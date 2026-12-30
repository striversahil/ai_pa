// locations.ts — Customer Master location vocabulary for the form pickers.
//
// mirror: founder-os_backend/src/modules/master-data/locations.ts (same
// states/districts/cities contract — catalog city hubs + live book districts).
import { stateOptionsForCountry } from "./countries";

export interface LocationCity {
  name: string;
  regionCode: string;
  zone: string;
  latitude: number;
  longitude: number;
  pincodes: string[];
}

export interface LocationOptions {
  states: string[];
  districts: string[];
  cities: LocationCity[];
  /** True when the selected state needs a district/pincode (server-owned). */
  districtRequired: boolean;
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

/** District choices: the catalog/live districts plus the record's current
 *  district when it is no longer offered (a rename/import must not blank the row). */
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

/** Find the catalog city hub matching a selected district/city. */
export function findCityLocation(cities: LocationCity[] | undefined, district: string): LocationCity | undefined {
  const key = String(district ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!key) return undefined;
  return (cities ?? []).find((city) => city.name.toLowerCase() === key);
}

export const EMPTY_LOCATION_OPTIONS: LocationOptions = { states: [], districts: [], cities: [], districtRequired: true };
