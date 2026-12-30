// location-resolve.ts — ONE client-location resolver for the manual New client
// form and the enquiry new-account request (both create a Customer Master row).
//
// Pincode confirms/defaults city + coordinates; a state unique among regions
// needs no district; a shared state requires its city hub or pincode. Region is
// derived through the sales region catalog + pasted India geography map.
import {
  districtLookupKey, routeFor, allRouteDistricts,
} from '../campaigns/route';
import { loadRegionCatalog } from '../sales-regions/region-sync';
import { loadGeoIndex } from '../sales-regions/geography-store';
import {
  geoStateKey, type GeoCityInfo, type GeoIndex, type GeoStateRecord,
} from '../sales-regions/geography-parse';
import {
  findGeoState, geoPincodeHit, matchGeoCity, stateResolvesWithoutDistrict,
} from '../sales-regions/geography-index';
import {
  isDomesticCountry, regionForCustomer as resolveRegion,
  type RegionCatalogRow,
} from '../sales-regions/region-policy';
import { zoneForRegion } from '../customer-push/pure';

type Db = any;

export interface ClientLocationInput {
  country?: string;
  state?: string;
  district?: string;
  pincode?: string;
  zone?: string;
  latitude?: string;
  longitude?: string;
}

export type LocationFailureCode =
  | 'district_required' | 'district_unknown' | 'pincode_invalid'
  | 'pincode_unknown' | 'pincode_state_mismatch' | 'region_unassigned';

export type ClientLocationResult =
  | {
      ok: true;
      state: string;
      district: string;
      pincode: string;
      latitude: string;
      longitude: string;
      region: string;
      /** Region-derived zone (R1→North, R2→Central, R3→East, R4→West & South). */
      zone: string;
      geoCity?: GeoCityInfo;
      geoState?: GeoStateRecord;
    }
  | { ok: false; code: LocationFailureCode; message: string };

const clean = (v: unknown, max = 80): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const fmtCoord = (v: unknown): string => {
  if (v === null || v === undefined || String(v).trim() === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : '';
};

function matchCatalogDistrict(raw: string, catalog: readonly RegionCatalogRow[]): string {
  const key = districtLookupKey(raw);
  if (!key) return '';
  for (const row of catalog) {
    for (const d of row.districts ?? []) {
      if (districtLookupKey(d) === key) return String(d);
    }
  }
  return '';
}

function matchRouteDistrict(raw: string, zone: string): string {
  const key = districtLookupKey(raw);
  if (!key) return '';
  const list = zone ? routeFor(zone) : allRouteDistricts();
  return list.find((d) => districtLookupKey(d) === key) ?? '';
}

/** Canonical district spelling accepted by the resolver (geography map city,
 *  Sales-region catalog or route map). One vocabulary for pickers + writes. */
export function canonicalDistrictForState(
  raw: string,
  state: string,
  catalog: readonly RegionCatalogRow[],
  geoIndex: GeoIndex | null,
): string {
  const name = clean(raw, 80);
  if (!name) return '';
  const geoState = state && geoIndex ? findGeoState(geoIndex, state) : null;
  const stateCity = geoIndex ? matchGeoCity(geoIndex, geoState, name) : null;
  if (stateCity) return stateCity.name;
  const catalogDistrict = matchCatalogDistrict(name, catalog);
  if (catalogDistrict) return catalogDistrict;
  return matchRouteDistrict(name, '');
}

/** True only when the state genuinely needs a district (shared state or one
 *  absent from the geography map). Mirrors the resolver's own check. */
export function districtRequiredForState(state: string, geoIndex: GeoIndex | null): boolean {
  const cleanState = clean(state, 80);
  if (!cleanState) return false;
  const geoState = geoIndex ? findGeoState(geoIndex, cleanState) : null;
  return !stateResolvesWithoutDistrict(geoState);
}

/** Resolve/validate one client location against the live catalog + geography map. */
export async function resolveClientLocation(db: Db, input: ClientLocationInput): Promise<ClientLocationResult> {
  const country = clean(input.country, 80);
  let state = clean(input.state, 80);
  const districtRaw = clean(input.district, 80);
  const pinRaw = clean(input.pincode, 12).replace(/\s+/g, '');
  const zone = clean(input.zone, 40);
  if (pinRaw && !/^\d{6}$/.test(pinRaw)) {
    return { ok: false, code: 'pincode_invalid', message: 'Pincode must be 6 digits' };
  }

  const [catalog, geoIndex] = await Promise.all([
    loadRegionCatalog(db).catch(() => [] as RegionCatalogRow[]),
    loadGeoIndex(db).catch(() => null),
  ]);
  const geoState = state && geoIndex ? findGeoState(geoIndex, state) : null;
  let district = '';
  let geoCity: GeoCityInfo | undefined;
  let pincode = pinRaw;

  if (districtRaw) {
    const catalogDistrict = matchCatalogDistrict(districtRaw, catalog);
    const stateCity = geoIndex ? matchGeoCity(geoIndex, geoState, districtRaw) : null;
    const routeDistrict = matchRouteDistrict(districtRaw, zone);
    if (stateCity) { district = stateCity.name; geoCity = stateCity; }
    else if (catalogDistrict) district = catalogDistrict;
    else if (routeDistrict) district = routeDistrict;
    else {
      return {
        ok: false, code: 'district_unknown',
        message: 'Choose a district from the Sales region district map',
      };
    }
  }

  if (!district) {
    const pinHit = pinRaw && geoIndex ? geoPincodeHit(geoIndex, pinRaw) : null;
    if (pinRaw) {
      if (!pinHit) {
        return { ok: false, code: 'pincode_unknown', message: `Pincode ${pinRaw} is not in the India geography map` };
      }
      if (state && geoStateKey(state) !== pinHit.stateKey) {
        return {
          ok: false, code: 'pincode_state_mismatch',
          message: `Pincode ${pinRaw} belongs to ${pinHit.state}, not ${state}`,
        };
      }
      if (!state) state = pinHit.state;
      district = pinHit.city;
      geoCity = geoIndex ? matchGeoCity(geoIndex, geoIndex.byState.get(pinHit.stateKey) ?? null, pinHit.city) ?? undefined : undefined;
    } else if (stateResolvesWithoutDistrict(geoState)) {
      // A state wholly inside one region resolves on its own — district is optional.
    } else if (state) {
      return {
        ok: false, code: 'district_required',
        message: 'Choose a district or enter a pincode to identify the sales region',
      };
    } else {
      return { ok: false, code: 'district_required', message: 'District is required' };
    }
  }

  if (!geoCity && geoIndex && district) {
    geoCity = matchGeoCity(geoIndex, geoState, district) ?? undefined;
  }
  if (!pincode && geoCity && geoCity.pincodes.length === 1) pincode = geoCity.pincodes[0];
  const latitude = fmtCoord(input.latitude) || (geoCity ? String(geoCity.latitude) : '');
  const longitude = fmtCoord(input.longitude) || (geoCity ? String(geoCity.longitude) : '');

  const region = resolveRegion(
    { country, state, district, pincode },
    catalog,
    geoIndex ?? undefined,
  );
  if (!region && isDomesticCountry(country)) {
    return {
      ok: false, code: 'region_unassigned',
      message: 'That district is not assigned to a sales region — add it in the Sales Controller first',
    };
  }
  return {
    ok: true, state, district, pincode, latitude, longitude, region,
    zone: zoneForRegion(region),
    geoCity, geoState: geoState ?? undefined,
  };
}
