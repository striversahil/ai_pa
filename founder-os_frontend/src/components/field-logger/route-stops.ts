// route-stops.ts — shared district-tour stop resolution for the Field Logger
// map and sequence list (region-scoped coordinates, deduped repeat stops).
import { resolveStop } from "@/field-logger/route-geo";

export interface RouteStop {
  n: number;
  district: string;
  lat: number;
  lon: number;
  repeat: number[];
}

export function normDistrict(raw: unknown): string {
  return String(raw ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function buildRouteStops(region: string, districts: string[]): { stops: RouteStop[]; missing: string[] } {
  const first = new Map<string, RouteStop>();
  districts.forEach((name, i) => {
    const hit = resolveStop(name, region);
    if (!hit) return;
    const key = `${hit.district}|${hit.lat}|${hit.lon}`;
    const prev = first.get(key);
    if (prev) { prev.repeat.push(i + 1); return; }
    first.set(key, { n: i + 1, district: hit.district, lat: hit.lat, lon: hit.lon, repeat: [i + 1] });
  });
  const stops = [...first.values()].sort((a, b) => a.n - b.n);
  const missing = districts.filter((d) => !resolveStop(d, region)).filter((d, i, a) => a.indexOf(d) === i);
  return { stops, missing };
}
