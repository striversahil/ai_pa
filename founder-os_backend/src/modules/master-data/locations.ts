// locations.ts — the Customer Master's location vocabulary for forms.
//
// State and district are selection fields. States merge the India geography
// catalog (Sales Controller textarea, mig 0260) with the distinct `state`
// values of the live book; districts merge the catalog's city hubs with the
// distinct route-synced `district` values — never a hardcoded list and never
// the legacy Zoho city columns. One cached read serves every picker;
// master-data writes bust the prefix with the summaries.
import { cached } from '../../shared/cache';
import { LIVE_WHERE, masterDb } from './store';
import {
  isDomesticCountry, regionForCustomer as resolveRegion, type RegionCatalogRow,
} from '../sales-regions/region-policy';
import type { GeoCityInfo, GeoPincodeHit } from '../sales-regions/geography-parse';
import { geoCitiesForState, geoPincodeHit } from '../sales-regions/geography-index';
import { loadGeoIndex } from '../sales-regions/geography-store';
import { loadRegionCatalog } from '../sales-regions/region-sync';
import { canonicalDistrictForState, districtRequiredForState } from './location-resolve';

export const LOCATIONS_PREFIX = 'master:locations:v2:';
const LOCATIONS_TTL_MS = 5 * 60 * 1000;

/** Route-synced district column (the only canonical district). */
const DISTRICT_SQL = `TRIM("district")`;

export interface LocationCity {
  name: string;
  regionCode: string;
  zone: string;
  latitude: number;
  longitude: number;
  pincodes: string[];
}

export interface LocationOptions {
  /** Distinct states/provinces of the chosen country (all countries when ''). */
  states: string[];
  /** Resolver-accepted districts for the chosen state (canonical spellings). */
  districts: string[];
  /** Catalog city metadata for the chosen state (coordinates + pincodes). */
  cities: LocationCity[];
  /** True when the chosen state needs a district/pincode to resolve a region. */
  districtRequired: boolean;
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

function dedupeStrings(lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const value = String(raw ?? '').replace(/\s+/g, ' ').trim();
      if (!value) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(value);
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function toLocationCity(info: GeoCityInfo): LocationCity {
  return {
    name: info.name,
    regionCode: info.regionCode,
    zone: info.zone,
    latitude: info.latitude,
    longitude: info.longitude,
    pincodes: info.pincodes,
  };
}

export async function getLocationOptions(country: string, state: string): Promise<LocationOptions> {
  const countryKey = country.trim();
  const stateKey = state.trim();
  return cached(`${LOCATIONS_PREFIX}${countryKey}|${stateKey}`, LOCATIONS_TTL_MS, async () => {
    const db = masterDb();
    const india = countryKey.length > 0 && isDomesticCountry(countryKey);
    const [geoIndex, catalog] = await Promise.all([
      loadGeoIndex(db).catch(() => null),
      loadRegionCatalog(db ?? undefined).catch(() => [] as RegionCatalogRow[]),
    ]);
    const geoStates = india && geoIndex ? geoIndex.states.map((s) => s.state) : [];
    const geoCities = india && stateKey && geoIndex ? geoCitiesForState(geoIndex, stateKey) : [];
    const districtRequired = districtRequiredForState(stateKey, geoIndex);
    if (!db) {
      const cities = geoCities.map(toLocationCity).sort((a, b) => a.name.localeCompare(b.name));
      return {
        states: dedupeStrings([geoStates]),
        districts: cities.map((c) => c.name),
        cities,
        districtRequired,
      };
    }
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
    const cities = geoCities.map(toLocationCity).sort((a, b) => a.name.localeCompare(b.name));
    // Only offer districts the resolver accepts AND that derive a region for
    // this country/state — a live-book spelling the resolver rejects must never
    // appear as a selectable option.
    const accepted = (raw: string): string => {
      const canonical = canonicalDistrictForState(raw, stateKey, catalog, geoIndex);
      if (!canonical) return '';
      if (india && !resolveRegion(
        { country: countryKey, state: stateKey, district: canonical, pincode: '' },
        catalog, geoIndex ?? undefined,
      )) return '';
      return canonical;
    };
    const liveDistricts = distinctPlaces((citiesRes?.results ?? []) as any[])
      .map(accepted).filter(Boolean);
    return {
      states: dedupeStrings([geoStates, distinctPlaces((statesRes?.results ?? []) as any[])]),
      districts: dedupeStrings([cities.map((c) => c.name), liveDistricts]),
      cities,
      districtRequired,
    };
  });
}

export interface PincodeLocation extends GeoPincodeHit {}

/** Resolve one 6-digit pincode to its state/city/region + default coordinates. */
export async function lookupPincodeLocation(pincode: string): Promise<GeoPincodeHit | null> {
  const pin = String(pincode ?? '').replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(pin)) return null;
  const index = await loadGeoIndex(masterDb()).catch(() => null);
  if (!index || index.states.length === 0) return null;
  return geoPincodeHit(index, pin);
}
