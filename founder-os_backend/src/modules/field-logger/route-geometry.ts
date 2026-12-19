// route-geometry.ts — road-following geometry for a region's field tour.
//
// Stops are resolved from the live geography catalog with the active region
// code (duplicate district names like Bilaspur HP/CG never collide), then sent
// to an OSRM-compatible router in chunks. The returned LineString is the actual
// road path between stops — never a straight line. Results are cached and
// invalidated when the district sequence / geography catalog changes.
import { cached } from '../../shared/cache';
import { loadGeoCatalog } from '../sales-regions/geography-store';
import { matchGeographyDistricts } from '../sales-regions/district-geography';
import { fetchRoadRoute } from './routing';

export class RouteGeometryError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'RouteGeometryError';
    this.status = status;
  }
}

export interface RouteStopPoint { district: string; lat: number; lon: number }
export interface RouteLeg {
  from: string; to: string; distanceMeters: number; durationSeconds: number;
}
export interface RoadLegendItem {
  road: string; distanceMeters: number; durationSeconds: number;
}
export interface FieldRouteGeometry {
  ok: true;
  region: string;
  provider: string;
  stops: RouteStopPoint[];
  geometry: { type: 'LineString'; coordinates: number[][] };
  distanceMeters: number;
  durationSeconds: number;
  legs: RouteLeg[];
  roadLegend: RoadLegendItem[];
}

const CHUNK_STOPS = 40;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function hashKey(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export function resolveRouteStops(
  districts: readonly string[],
  region: string,
  geoStates: Parameters<typeof matchGeographyDistricts>[1],
): { stops: RouteStopPoint[]; missing: string[] } {
  const code = String(region ?? '').trim().toUpperCase();
  const stops: RouteStopPoint[] = [];
  const missing: string[] = [];
  for (const raw of districts ?? []) {
    const name = String(raw ?? '').trim();
    if (!name) continue;
    const matches = matchGeographyDistricts(name, geoStates);
    const pick = matches.find((m) => m.regionCode === code) ?? matches[0];
    if (!pick || !Number.isFinite(pick.latitude) || !Number.isFinite(pick.longitude)) {
      missing.push(name);
      continue;
    }
    stops.push({ district: pick.name, lat: pick.latitude, lon: pick.longitude });
  }
  return { stops, missing };
}

interface ChunkResponse {
  distance: number;
  duration: number;
  geometry?: { coordinates?: number[][] };
  legs?: Array<{
    distance?: number;
    duration?: number;
    steps?: Array<{ name?: string; ref?: string; distance?: number; duration?: number }>;
  }>;
}

function cacheIdentity(baseUrlRaw?: string): string {
  const configured = String(baseUrlRaw ?? '').trim().replace(/\/+$/, '');
  return `${configured ? `configured:${configured}` : 'fallback-chain'}:simplified`;
}

export async function buildFieldRouteGeometry(
  db: D1Database,
  region: string,
  districts: readonly string[],
  baseUrlRaw?: string,
): Promise<FieldRouteGeometry> {
  const code = String(region ?? '').trim().toUpperCase();
  const geoStates = await loadGeoCatalog(db);
  const { stops, missing } = resolveRouteStops(districts, code, geoStates);
  if (missing.length) {
    throw new RouteGeometryError(`No map point for district(s): ${missing.slice(0, 6).join(', ')}`, 422);
  }
  if (stops.length < 2) throw new RouteGeometryError('At least two districts are needed for a road route', 422);
  const identity = cacheIdentity(baseUrlRaw);
  const keyText = stops.map((s) => `${s.district}:${s.lat.toFixed(4)},${s.lon.toFixed(4)}`).join('|');
  const cacheKey = `field-route-geom:${code}:${hashKey(`${identity}|${keyText}`)}`;
  return cached<FieldRouteGeometry>(cacheKey, CACHE_TTL_MS, async () => {
    const chunks: RouteStopPoint[][] = [];
    for (let i = 0; i < stops.length - 1; i += CHUNK_STOPS - 1) {
      chunks.push(stops.slice(i, i + CHUNK_STOPS));
    }
    const { provider, parts } = await fetchRoadRoute(baseUrlRaw, chunks).catch((e: any) => {
      throw new RouteGeometryError(String(e?.message || 'road router unavailable'), 502);
    });
    const coordinates: number[][] = [];
    const legs: RouteLeg[] = [];
    const legend = new Map<string, RoadLegendItem>();
    let distanceMeters = 0;
    let durationSeconds = 0;
    parts.forEach((part, index) => {
      distanceMeters += Number(part.distance) || 0;
      durationSeconds += Number(part.duration) || 0;
      const coords = Array.isArray(part.geometry?.coordinates) ? part.geometry.coordinates : [];
      for (const coord of coords) {
        if (index > 0 && coordinates.length && coord[0] === coordinates[coordinates.length - 1][0] && coord[1] === coordinates[coordinates.length - 1][1]) continue;
        if (Array.isArray(coord) && coord.length >= 2) coordinates.push([Number(coord[0]), Number(coord[1])]);
      }
      const chunkStops = chunks[index] ?? [];
      (part.legs ?? []).forEach((leg, legIndex) => {
        const from = chunkStops[legIndex]?.district ?? '';
        const to = chunkStops[legIndex + 1]?.district ?? '';
        if (from && to) {
          legs.push({
            from, to,
            distanceMeters: Math.round(Number(leg.distance) || 0),
            durationSeconds: Math.round(Number(leg.duration) || 0),
          });
        }
        for (const step of leg.steps ?? []) {
          const label = [String(step.ref ?? '').trim(), String(step.name ?? '').trim()].filter(Boolean).join(' · ');
          if (!label) continue;
          const dist = Number(step.distance) || 0;
          const dur = Number(step.duration) || 0;
          const item = legend.get(label) ?? { road: label, distanceMeters: 0, durationSeconds: 0 };
          item.distanceMeters += dist;
          item.durationSeconds += dur;
          legend.set(label, item);
        }
      });
    });
    if (coordinates.length < 2) throw new RouteGeometryError('Road router returned no geometry', 502);
    const roadLegend = [...legend.values()]
      .map((r) => ({ ...r, distanceMeters: Math.round(r.distanceMeters), durationSeconds: Math.round(r.durationSeconds) }))
      .sort((a, b) => b.distanceMeters - a.distanceMeters)
      .slice(0, 15);
    return {
      ok: true,
      region: code,
      provider: provider.label,
      stops,
      geometry: { type: 'LineString', coordinates },
      distanceMeters: Math.round(distanceMeters),
      durationSeconds: Math.round(durationSeconds),
      legs,
      roadLegend,
    };
  });
}
