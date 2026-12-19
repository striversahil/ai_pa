// routing.ts — one road-router client for field route geometry + next-visit.
//
// Production must never depend on the public OSRM demo as its only upstream.
// A configured OSRM instance (OSRM_BASE_URL) is primary, followed by public
// OSRM-compatible fallbacks. A provider that returns 403/429 is put on a short
// cooldown and skipped, so one blocked upstream cannot poison the map.

export interface RoadProvider {
  id: string;
  label: string;
  baseUrl: string;
}

const USER_AGENT = 'BrindavanUdyog-FieldLogger/1.0 (+https://field-logger.pages.dev)';
const REQUEST_TIMEOUT_MS = 18_000;
const COOLDOWN_AUTH_MS = 10 * 60 * 1000;
const COOLDOWN_NETWORK_MS = 30 * 1000;

const FALLBACKS: RoadProvider[] = [
  { id: 'osm-de', label: 'OSRM · OpenStreetMap DE', baseUrl: 'https://routing.openstreetmap.de/routed-car' },
  { id: 'osrm-demo', label: 'OSRM public demo', baseUrl: 'https://router.project-osrm.org' },
];

const cooldownUntil = new Map<string, number>();

function cleanBase(raw: string): string {
  return String(raw ?? '').trim().replace(/\/+$/, '');
}

/** Primary first, then fallbacks, de-duplicated by base URL. */
export function resolveRoadProviders(primaryRaw?: string): RoadProvider[] {
  const primary = cleanBase(primaryRaw ?? '');
  const all: RoadProvider[] = [];
  // The public demo must never be promoted to primary, even by stale config.
  if (primary && primary !== 'https://router.project-osrm.org') {
    all.push({ id: 'configured', label: 'OSRM', baseUrl: primary });
  }
  for (const row of FALLBACKS) all.push(row);
  const seen = new Set<string>();
  return all.filter((row) => {
    if (!row.baseUrl || seen.has(row.baseUrl)) return false;
    seen.add(row.baseUrl);
    return true;
  });
}

function isCooling(provider: RoadProvider): boolean {
  const until = cooldownUntil.get(provider.baseUrl) ?? 0;
  if (until <= Date.now()) {
    cooldownUntil.delete(provider.baseUrl);
    return false;
  }
  return true;
}

function cool(provider: RoadProvider, ms: number): void {
  cooldownUntil.set(provider.baseUrl, Date.now() + ms);
}

export class RoadRouterError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'RoadRouterError';
    this.status = status;
  }
}

async function getOsrm(provider: RoadProvider, path: string): Promise<any> {
  const url = `${provider.baseUrl}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e: any) {
    cool(provider, COOLDOWN_NETWORK_MS);
    throw new RoadRouterError(`${provider.label}: ${e?.message || 'network error'}`, 502);
  }
  if (!res.ok) {
    // 403/429 is upstream throttling/blocking — rotate away for longer.
    cool(provider, res.status === 403 || res.status === 429 ? COOLDOWN_AUTH_MS : COOLDOWN_NETWORK_MS);
    throw new RoadRouterError(`${provider.label} returned HTTP ${res.status}`, 502);
  }
  const data: any = await res.json().catch(() => null);
  if (data?.code !== 'Ok') {
    cool(provider, COOLDOWN_NETWORK_MS);
    const message = String(data?.message || data?.code || 'invalid router response').trim();
    throw new RoadRouterError(`${provider.label}: ${message}`, 502);
  }
  return data;
}

export interface RoadRouteChunk<T = any> {
  distance: number;
  duration: number;
  geometry?: { coordinates?: number[][] };
  legs?: T[];
}

/** Run all route chunks on one provider so a route never mixes geometry sources. */
export async function fetchRoadRoute(
  primary: string | undefined,
  chunks: Array<Array<{ lat: number; lon: number }>>,
): Promise<{ provider: RoadProvider; parts: RoadRouteChunk[] }> {
  const providers = resolveRoadProviders(primary);
  const ordered = [...providers.filter((p) => !isCooling(p)), ...providers.filter((p) => isCooling(p))];
  let lastErr: unknown = null;
  for (const provider of ordered) {
    try {
      const parts: RoadRouteChunk[] = [];
      for (const chunk of chunks) {
        const coords = chunk.map((p) => `${p.lon},${p.lat}`).join(';');
        const data = await getOsrm(
          provider,
          // `simplified` keeps the road-following polyline but drops 99% of
          // redundant shape points, so region maps render fast in the browser.
          `/route/v1/driving/${coords}?overview=simplified&geometries=geojson&steps=true&alternatives=false`,
        );
        const route = data?.routes?.[0];
        if (!route) throw new RoadRouterError(`${provider.label} returned no route`, 502);
        parts.push(route as RoadRouteChunk);
      }
      return { provider, parts };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new RoadRouterError('No road router available', 502);
}

export interface RoadMatrixResult {
  provider: RoadProvider;
  durations: number[][];
  distances: number[][];
}

/** Road duration/distance matrix across the same provider chain. */
export async function fetchRoadMatrix(
  primary: string | undefined,
  points: Array<{ lat: number; lon: number }>,
): Promise<RoadMatrixResult> {
  const providers = resolveRoadProviders(primary);
  const ordered = [...providers.filter((p) => !isCooling(p)), ...providers.filter((p) => isCooling(p))];
  let lastErr: unknown = null;
  for (const provider of ordered) {
    try {
      const coords = points.map((p) => `${p.lon},${p.lat}`).join(';');
      const data = await getOsrm(provider, `/table/v1/driving/${coords}?annotations=duration,distance`);
      if (!Array.isArray(data?.durations) || !Array.isArray(data?.distances)) {
        throw new RoadRouterError(`${provider.label} returned no matrix`, 502);
      }
      return {
        provider,
        durations: data.durations as number[][],
        distances: data.distances as number[][],
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new RoadRouterError('No road router available', 502);
}
