// district-detect.ts — auto-detect the field staffer's current district.
//
// Pairing is staffer-scoped (no fixed city posting). The staffer's assigned
// regions (Sales team chart / HR salesRegions) define the allowed district
// sequence; the India geography catalog supplies each district hub's lat/lon.
// The nearest allowed district hub to the phone's GPS fix is the detected
// district used for client search, visit drafts and expenses.
import { parseRegionList } from '../org/types';
import { loadRegionCatalog } from '../sales-regions/region-sync';
import { loadGeoCatalog } from '../sales-regions/geography-store';
import { matchGeographyDistricts } from '../sales-regions/district-geography';
import { districtLookupKey } from '../campaigns/route';
import { canonicalStateKey } from '../sales-regions/state-key';
import { reverseGeocodePlace } from './reverse-geocode';

type Db = any;

export interface DistrictStop {
  district: string;
  state: string;
  region: string;
  lat: number;
  lon: number;
}

export interface DetectedDistrict {
  district: string;
  state: string;
  region: string;
  lat: number;
  lon: number;
  distanceMeters: number;
}

export type DetectResult =
  | ({ ok: true } & DetectedDistrict)
  | { ok: false; reason: 'no-region' | 'no-districts' | 'outside-region' | 'none' };

/** A fix farther than this from every district hub is outside the India catalogue. */
const MAX_DETECT_METERS = 500_000;

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

/** Region codes assigned to this staffer (upper-cased, unique). */
export function memberRegions(member: any): string[] {
  const out: string[] = [];
  for (const raw of parseRegionList(member?.salesRegions)) {
    const code = String(raw ?? '').trim().toUpperCase();
    if (/^R[1-4]$/.test(code) && !out.includes(code)) out.push(code);
  }
  return out;
}

/** Allowed district stops for the staffer's assigned regions, in region order. */
export async function allowedDistrictStops(db: Db, member: any): Promise<DistrictStop[]> {
  const regions = memberRegions(member);
  if (regions.length === 0) return [];
  const [catalog, geoStates] = await Promise.all([
    loadRegionCatalog(db).catch(() => [] as any[]),
    loadGeoCatalog(db).catch(() => [] as any[]),
  ]);
  const out: DistrictStop[] = [];
  const seen = new Set<string>();
  for (const code of regions) {
    const row = (catalog as any[]).find((r) => String(r.code ?? '').toUpperCase() === code);
    if (!row) continue;
    const districts: string[] = Array.isArray(row.districts) ? row.districts : [];
    for (const raw of districts) {
      const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
      if (!name) continue;
      const matches = matchGeographyDistricts(name, geoStates as any[]);
      const pick = matches.find((m) => m.regionCode === code) ?? matches[0];
      if (!pick || !Number.isFinite(pick.latitude) || !Number.isFinite(pick.longitude)) continue;
      const key = `${code}|${districtLookupKey(name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        district: name,
        state: String(pick.state ?? ''),
        region: code,
        lat: Number(pick.latitude),
        lon: Number(pick.longitude),
      });
    }
  }
  return out;
}

/** Every district hub in the India geography catalogue (state-scoped access). */
export async function allDistrictStops(db: Db): Promise<DistrictStop[]> {
  const states = await loadGeoCatalog(db).catch(() => [] as any[]);
  const out: DistrictStop[] = [];
  const seen = new Set<string>();
  for (const record of states as any[]) {
    const state = String(record?.state ?? '').trim();
    if (!state) continue;
    const fallbackRegion = Array.isArray(record?.regions) && record.regions[0] ? String(record.regions[0]).toUpperCase() : '';
    for (const item of (record?.payload ?? []) as any[]) {
      const name = String(item?.city_hub?.name ?? '').replace(/\s+/g, ' ').trim();
      const lat = Number(item?.city_hub?.latitude);
      const lon = Number(item?.city_hub?.longitude);
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const rawRegion = String(item?.regionCode ?? item?.region ?? fallbackRegion).toUpperCase();
      const region = /^R[1-4]$/.test(rawRegion) ? rawRegion : fallbackRegion;
      const key = `${canonicalStateKey(state)}|${districtLookupKey(name)}|${region}|${lat}|${lon}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ district: name, state, region, lat, lon });
    }
  }
  return out;
}

/** Canonical catalogue state name for a raw/reverse-geocoded state label. */
export async function resolveStateName(db: Db, raw: unknown): Promise<string> {
  const wanted = canonicalStateKey(raw);
  if (!wanted) return '';
  const states = await loadGeoCatalog(db).catch(() => [] as any[]);
  const hit = (states as any[]).find((row) =>
    canonicalStateKey(row?.state) === wanted || canonicalStateKey(row?.rawState) === wanted);
  return String(hit?.state ?? '');
}

/** All states in the catalogue, sorted (for the phone's state fallback picker). */
export async function stateChoices(db: Db): Promise<string[]> {
  const states = await loadGeoCatalog(db).catch(() => [] as any[]);
  return [...new Set((states as any[]).map((row) => String(row?.state ?? '').trim()).filter(Boolean))].sort();
}

/** Best district/region inside a chosen state for display and visit reporting. */
export async function pickDistrictForState(
  db: Db, rawState: unknown, lat?: number | null, lon?: number | null, rawDistrict?: unknown,
): Promise<DistrictStop | null> {
  const state = await resolveStateName(db, rawState);
  if (!state) return null;
  const key = canonicalStateKey(state);
  const stops = (await allDistrictStops(db)).filter((stop) => canonicalStateKey(stop.state) === key);
  if (!stops.length) return null;
  const wantedDistrict = districtLookupKey(String(rawDistrict ?? '').trim());
  if (wantedDistrict) {
    const exact = stops.filter((stop) => districtLookupKey(stop.district) === wantedDistrict);
    if (exact.length) return detectNearestDistrict(exact, Number.isFinite(Number(lat)) ? Number(lat) : exact[0].lat, Number.isFinite(Number(lon)) ? Number(lon) : exact[0].lon) ?? exact[0];
  }
  if (Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))) {
    const nearest = detectNearestDistrict(stops, Number(lat), Number(lon));
    if (nearest) return {
      district: nearest.district, state: nearest.state, region: nearest.region, lat: nearest.lat, lon: nearest.lon,
    };
  }
  return stops[0];
}

/** Nearest allowed district hub to a GPS fix. */
export function detectNearestDistrict(stops: DistrictStop[], lat: number, lon: number): DetectedDistrict | null {
  let best: DistrictStop | null = null;
  let bestMeters = Number.POSITIVE_INFINITY;
  for (const stop of stops) {
    const meters = haversineMeters(lat, lon, stop.lat, stop.lon);
    if (meters < bestMeters) { bestMeters = meters; best = stop; }
  }
  if (!best) return null;
  return {
    district: best.district,
    state: best.state,
    region: best.region,
    lat: best.lat,
    lon: best.lon,
    distanceMeters: Math.round(bestMeters),
  };
}

/** Resolve the actual state/district from a GPS fix across India. Reverse
 *  geocoding supplies the state (district is only a display label); the full
 *  district catalogue is the offline/no-upstream fallback. */
export async function detectFieldLocation(db: Db, lat: number, lon: number): Promise<DetectResult> {
  const [stops, place] = await Promise.all([
    allDistrictStops(db),
    reverseGeocodePlace(lat, lon).catch(() => ({ state: '', district: '', area: '' })),
  ]);
  if (stops.length === 0) return { ok: false, reason: 'no-districts' };
  const stateKey = canonicalStateKey(place.state);
  if (stateKey) {
    const inState = stops.filter((stop) => canonicalStateKey(stop.state) === stateKey);
    if (inState.length) {
      const wantedDistrict = districtLookupKey(place.district);
      const exact = wantedDistrict
        ? inState.filter((stop) => districtLookupKey(stop.district) === wantedDistrict)
        : [];
      const candidates = exact.length ? exact : inState;
      const hit = detectNearestDistrict(candidates, lat, lon);
      if (hit) return { ok: true, ...hit, state: inState[0].state };
    }
  }
  const hit = detectNearestDistrict(stops, lat, lon);
  if (!hit) return { ok: false, reason: 'none' };
  if (hit.distanceMeters > MAX_DETECT_METERS) return { ok: false, reason: 'outside-region' };
  return { ok: true, ...hit };
}

/** Kept for existing callers: state-scoped now, no member-region restriction. */
export async function detectDistrictForMember(db: Db, _member: any, lat: number, lon: number): Promise<DetectResult> {
  return detectFieldLocation(db, lat, lon);
}

/** Resolve a district by name anywhere in the catalogue (optionally a state). */
export async function resolveAnyDistrict(
  db: Db, rawDistrict: unknown, rawState?: unknown,
): Promise<DistrictStop | null> {
  const wanted = districtLookupKey(String(rawDistrict ?? '').trim());
  if (!wanted) return null;
  const stateKey = canonicalStateKey(rawState);
  let stops = await allDistrictStops(db);
  if (stateKey) stops = stops.filter((stop) => canonicalStateKey(stop.state) === stateKey);
  return stops.find((stop) => districtLookupKey(stop.district) === wanted) ?? null;
}

/** Back-compat helper for old callers: any valid district is allowed now. */
export async function resolveAllowedDistrict(
  db: Db, _member: any, rawDistrict: unknown,
): Promise<DistrictStop | null> {
  return resolveAnyDistrict(db, rawDistrict);
}
