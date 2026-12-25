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

/** A fix farther than this from every assigned district hub is outside territory. */
const MAX_DETECT_METERS = 250_000;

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

export async function detectDistrictForMember(db: Db, member: any, lat: number, lon: number): Promise<DetectResult> {
  const regions = memberRegions(member);
  if (regions.length === 0) return { ok: false, reason: 'no-region' };
  const stops = await allowedDistrictStops(db, member);
  if (stops.length === 0) return { ok: false, reason: 'no-districts' };
  const hit = detectNearestDistrict(stops, lat, lon);
  if (!hit) return { ok: false, reason: 'none' };
  if (hit.distanceMeters > MAX_DETECT_METERS) return { ok: false, reason: 'outside-region' };
  return { ok: true, ...hit };
}

/** Validate a requested district against the staffer's allowed districts. */
export async function resolveAllowedDistrict(
  db: Db, member: any, rawDistrict: unknown,
): Promise<DistrictStop | null> {
  const wanted = districtLookupKey(String(rawDistrict ?? '').trim());
  if (!wanted) return null;
  const stops = await allowedDistrictStops(db, member);
  return stops.find((stop) => districtLookupKey(stop.district) === wanted) ?? null;
}
