// next-visit.ts — on-demand "best next visit" from the staffer's live GPS.
//
// Origin = latest phone location. Candidate stops = the posted region's saved
// district travel sequence (geography-resolved, region-scoped). Nearest 16
// candidates form a small road distance/duration matrix via OSRM table; the
// order is solved by nearest-neighbour + 2-opt (local Worker fallback, or an
// optional tiny optimizer container at OPTIMIZER_URL). No container is needed
// for the default path; the optimizer is only woken if configured.
import { loadRegionCatalog } from '../sales-regions/region-sync';
import { loadGeoCatalog } from '../sales-regions/geography-store';
import { resolveRouteStops, type RouteStopPoint } from './route-geometry';
import { fetchRoadMatrix } from './routing';

type Db = any;

export class NextVisitError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'NextVisitError';
    this.status = status;
  }
}

export interface NextVisitStop extends RouteStopPoint {
  distanceMeters: number;
  durationSeconds: number;
}

export interface NextVisitResult {
  ok: true;
  provider: string;
  current: { lat: number; lon: number; accuracy: number; capturedAt: string };
  currentDistrict: string | null;
  best: NextVisitStop;
  next: NextVisitStop[];
  ordered: NextVisitStop[];
  excluded: string[];
  route: { distanceMeters: number; durationSeconds: number };
}

const SHORTLIST = 16;

function normalName(raw: unknown): string {
  return String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function haversineMeters(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

function fallbackMatrix(lat: number, lon: number, stops: RouteStopPoint[]): { durations: number[][]; distances: number[][] } {
  const nodes = [{ lat, lon }, ...stops];
  const n = nodes.length;
  const durations = Array.from({ length: n }, () => Array(n).fill(0));
  const distances = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = haversineMeters(nodes[i].lat, nodes[i].lon, nodes[j].lat, nodes[j].lon);
      distances[i][j] = Math.round(d);
      durations[i][j] = Math.round(d / (40 * 1000 / 3600));
    }
  }
  return { durations, distances };
}

async function roadMatrix(baseUrl: string, lat: number, lon: number, stops: RouteStopPoint[]): Promise<{ durations: number[][]; distances: number[][]; provider: string }> {
  const points = [{ lat, lon }, ...stops];
  const matrix = await fetchRoadMatrix(baseUrl || undefined, points);
  return { durations: matrix.durations, distances: matrix.distances, provider: matrix.provider.label };
}

/** Nearest-neighbour + 2-opt open path starting at node 0. */
export function solveRouteOrder(matrix: number[][], start = 0): number[] {
  const n = matrix.length;
  if (n <= 1) return [start];
  const unvisited = new Set<number>();
  for (let i = 0; i < n; i++) if (i !== start) unvisited.add(i);
  const order = [start];
  let cur = start;
  while (unvisited.size) {
    let best = -1;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const idx of unvisited) {
      const c = Number(matrix[cur]?.[idx]);
      const cost = Number.isFinite(c) ? c : Number.POSITIVE_INFINITY;
      if (cost < bestCost) { bestCost = cost; best = idx; }
    }
    if (best < 0) break;
    order.push(best);
    unvisited.delete(best);
    cur = best;
  }
  const costOf = (ord: number[]): number => {
    let total = 0;
    for (let i = 0; i < ord.length - 1; i++) {
      const c = Number(matrix[ord[i]]?.[ord[i + 1]]);
      if (!Number.isFinite(c)) return Number.POSITIVE_INFINITY;
      total += c;
    }
    return total;
  };
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 60) {
    improved = false;
    let base = costOf(order);
    for (let i = 1; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const candidate = [
          ...order.slice(0, i),
          ...order.slice(i, j + 1).reverse(),
          ...order.slice(j + 1),
        ];
        const cost = costOf(candidate);
        if (cost + 1e-6 < base) {
          order.splice(0, order.length, ...candidate);
          base = cost;
          improved = true;
        }
      }
    }
  }
  return order;
}

async function remoteOrder(optimizerUrl: string, matrix: number[][], start: number): Promise<number[] | null> {
  try {
    const res = await fetch(`${optimizerUrl.replace(/\/+$/, '')}/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matrix, startIndex: start }),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const order = data?.order;
    if (!Array.isArray(order) || order.length !== matrix.length) return null;
    if (!order.every((v: any) => Number.isInteger(v) && v >= 0 && v < matrix.length)) return null;
    return order as number[];
  } catch {
    return null;
  }
}

export async function nextBestVisit(
  db: Db,
  posting: { region: string; city: string } | null,
  input: { lat?: unknown; lon?: unknown; accuracy?: unknown; capturedAt?: unknown; exclude?: unknown },
  location: { lat: number; lon: number; accuracy: number; capturedAt: string },
  baseUrl?: string,
  optimizerUrl?: string,
): Promise<NextVisitResult> {
  const region = String(posting?.region ?? '').trim().toUpperCase();
  if (!region) throw new NextVisitError('You are not posted to a region yet', 403);
  const [catalog, geoStates] = await Promise.all([
    loadRegionCatalog(db),
    loadGeoCatalog(db),
  ]);
  const row = catalog.find((r) => String(r.code).toUpperCase() === region);
  const districts = row?.districts?.length ? row.districts : [];
  if (!districts.length) throw new NextVisitError('No district sequence is saved for this region', 422);
  const resolved = resolveRouteStops(districts, region, geoStates);
  if (resolved.missing.length) {
    throw new NextVisitError(`No map point for district(s): ${resolved.missing.slice(0, 5).join(', ')}`, 422);
  }
  const allStops = resolved.stops;
  const excludeSet = new Set<string>(
    (Array.isArray(input.exclude) ? input.exclude : []).map((d) => normalName(d)).filter(Boolean),
  );
  const nearest = allStops
    .map((s) => ({ stop: s, meters: haversineMeters(location.lat, location.lon, s.lat, s.lon) }))
    .sort((a, b) => a.meters - b.meters)[0];
  const autoSkip = nearest && nearest.meters < 25000 && allStops.length > 1 ? normalName(nearest.stop.district) : '';
  const excluded: string[] = [];
  const candidates = allStops.filter((s) => {
    const key = normalName(s.district);
    if (excludeSet.has(key)) { excluded.push(s.district); return false; }
    if (autoSkip && key === autoSkip) { excluded.push(s.district); return false; }
    return true;
  });
  if (!candidates.length) throw new NextVisitError('No remaining district stops to recommend', 422);

  const shortlist = candidates
    .map((s) => ({ stop: s, meters: haversineMeters(location.lat, location.lon, s.lat, s.lon) }))
    .sort((a, b) => a.meters - b.meters)
    .slice(0, SHORTLIST)
    .map((x) => x.stop);

  let matrix: { durations: number[][]; distances: number[][] } | null = null;
  let provider = 'OSRM road matrix';
  try {
    const road = await roadMatrix(String(baseUrl || ''), location.lat, location.lon, shortlist);
    matrix = { durations: road.durations, distances: road.distances };
    provider = `${road.provider} matrix`;
  } catch {
    matrix = fallbackMatrix(location.lat, location.lon, shortlist);
    provider = 'distance fallback';
  }
  const durations = matrix.durations;
  let order = optimizerUrl ? await remoteOrder(optimizerUrl, durations, 0) : null;
  if (order) provider = `${provider} + optimizer`;
  if (!order) order = solveRouteOrder(durations, 0);
  const ordered: NextVisitStop[] = order.slice(1)
    .map((idx) => {
      const stop = shortlist[idx - 1];
      const duration = Number(durations[0]?.[idx]);
      const distance = Number(matrix!.distances[0]?.[idx]);
      return {
        ...stop,
        durationSeconds: Math.round(Number.isFinite(duration) ? duration : 0),
        distanceMeters: Math.round(Number.isFinite(distance) ? distance : 0),
      };
    })
    .filter(Boolean);
  if (!ordered.length) throw new NextVisitError('Could not rank any stops', 422);
  let routeDistance = 0;
  let routeDuration = 0;
  for (let i = 0; i < order.length - 1; i++) {
    routeDistance += Number(matrix.distances[order[i]]?.[order[i + 1]]) || 0;
    routeDuration += Number(durations[order[i]]?.[order[i + 1]]) || 0;
  }
  return {
    ok: true,
    provider,
    current: { ...location },
    currentDistrict: nearest && nearest.meters < 25000 ? nearest.stop.district : null,
    best: ordered[0],
    next: ordered.slice(0, 5),
    ordered,
    excluded,
    route: { distanceMeters: Math.round(routeDistance), durationSeconds: Math.round(routeDuration) },
  };
}
