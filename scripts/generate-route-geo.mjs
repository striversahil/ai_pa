#!/usr/bin/env node
/**
 * generate-route-geo.mjs — rebuild founder-os_frontend/src/field-logger/route-geo.ts
 * from resources/json/india_route_districts_by_region.json.
 *
 * Coordinates are region-scoped: district names repeat across states
 * (Bilaspur HP/CG, Pratapgarh RJ/UP, Hamirpur HP/UP, Balrampur CG/UP), so the
 * map must resolve a stop with the active region code, never by name alone.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SOURCE = join(ROOT, 'resources', 'json', 'india_route_districts_by_region.json');
const TARGET = join(ROOT, 'founder-os_frontend', 'src', 'field-logger', 'route-geo.ts');
const REGION_BY_LABEL = { North: 'R1', Central: 'R2', East: 'R3', 'West & South': 'R4' };

const PREV = {
  'Ahmednagar': 'Ahilyanagar (Ahmednagar)',
  'Aurangabad': 'Chhatrapati Sambhajinagar (Aurangabad)',
  'Bametara': 'Bemetara',
  'Delhi': 'Central Delhi',
  'East Sikkim': 'Gangtok',
  'Ganganagar': 'Sri Ganganagar',
  'Hoshangabad': 'Narmadapuram',
  'Janjgir Champa': 'Janjgir-Champa',
  'Kancheepuram': 'Kanchipuram',
  'Mumbai': 'Mumbai City',
  'Osmanabad': 'Dharashiv (Osmanabad)',
  'Rae Bareli': 'Raebareli',
  'S.A.S. Nagar': 'Sahibzada Ajit Singh Nagar (Mohali)',
  'Saraikela-Kharsawan': 'Seraikela Kharsawan',
  'Sundargarh': 'Sundergarh',
  'Thiruvallur': 'Tiruvallur',
  'Warangal Urban': 'Hanumakonda',
};
const ALIAS = {
  'Delhi': 'Central Delhi',
  'East Sikkim': 'Gangtok',
  'Ganganagar': 'Sri Ganganagar',
  'Kancheepuram': 'Kanchipuram',
  'Mumbai': 'Mumbai City',
  'S.A.S. Nagar': 'Sahibzada Ajit Singh Nagar (Mohali)',
  'Saraikela-Kharsawan': 'Seraikela Kharsawan',
  'Thiruvallur': 'Tiruvallur',
  'Warangal Urban': 'Warangal',
};

function main() {
  const states = JSON.parse(readFileSync(SOURCE, 'utf8'));
  const byRegion = { R1: {}, R2: {}, R3: {}, R4: {} };
  const nameRegions = new Map();
  for (const state of states) {
    for (const entry of state.payload ?? []) {
      const name = String(entry?.city_hub?.name ?? '').replace(/\s+/g, ' ').trim();
      const region = REGION_BY_LABEL[String(entry?.region ?? '').trim()];
      const lat = Number(entry?.city_hub?.latitude);
      const lon = Number(entry?.city_hub?.longitude);
      if (!name || !region || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const existing = byRegion[region][name];
      if (!existing) byRegion[region][name] = [lat, lon];
      if (!nameRegions.has(name)) nameRegions.set(name, new Set());
      nameRegions.get(name).add(region);
    }
  }
  const unique = {};
  for (const [region, map] of Object.entries(byRegion)) {
    for (const [name, coords] of Object.entries(map)) {
      if (nameRegions.get(name)?.size === 1) unique[name] = coords;
    }
  }
  const sortObj = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
  const regionRows = Object.entries(sortObj(byRegion)).map(([code, obj]) => {
    const body = Object.entries(sortObj(obj)).map(([name, coords]) => `    ${JSON.stringify(name)}: [${coords[0]}, ${coords[1]}],`).join('\n');
    return `  ${code}: {\n${body}\n  },`;
  }).join('\n');
  const uniqueBody = Object.entries(sortObj(unique)).map(([name, coords]) => `  ${JSON.stringify(name)}: [${coords[0]}, ${coords[1]}],`).join('\n');

  const out = `// route-geo.ts — district → lat/lon for the field route map.
//
// GENERATED from resources/json/india_route_districts_by_region.json — do not hand-edit.
// Regenerate with scripts/generate-route-geo.mjs. Coordinates are REGION-SCOPED:
// district names repeat across states (Bilaspur HP/CG, Pratapgarh RJ/UP,
// Hamirpur HP/UP, Balrampur CG/UP), so resolveStop MUST receive the active region
// code. GEO keeps only globally unique names as a legacy fallback.
export const GEO_BY_REGION: Record<string, Record<string, [number, number]>> = {
${regionRows}
};

export const GEO: Record<string, [number, number]> = {
${uniqueBody}
};

const PREV: Record<string, string> = ${JSON.stringify(PREV, null, 2).replace(/\n/g, '\n')};

const ALIAS: Record<string, string> = ${JSON.stringify(ALIAS, null, 2).replace(/\n/g, '\n')};

export interface ResolvedStop { district: string; lat: number; lon: number }

function fromMap(map: Record<string, [number, number]>, name: string, district: string): ResolvedStop | null {
  const hit = map[name];
  return hit ? { district, lat: hit[0], lon: hit[1] } : null;
}

/** Visiting-order name + active region → map point. Region is required for
 *  duplicate district names; without it only globally unique names resolve. */
export function resolveStop(name: string, region = ''): ResolvedStop | null {
  const code = String(region ?? '').trim().toUpperCase();
  const canon = PREV[name] ?? ALIAS[name] ?? '';
  if (code) {
    const map = GEO_BY_REGION[code];
    if (!map) return null;
    const direct = fromMap(map, name, name);
    if (direct) return direct;
    if (canon) {
      const aliased = fromMap(map, canon, canon);
      if (aliased) return aliased;
    }
    return null;
  }
  const direct = fromMap(GEO, name, name);
  if (direct) return direct;
  if (canon) {
    const aliased = fromMap(GEO, canon, canon);
    if (aliased) return aliased;
  }
  return null;
}
`;
  writeFileSync(TARGET, out);
  console.error(`Generated ${TARGET}: ${Object.values(byRegion).map((m) => Object.keys(m).length).join('/')} region districts, ${Object.keys(unique).length} unique.`);
}
main();
