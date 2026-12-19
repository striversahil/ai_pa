// district-geography.ts — geography-backed district ownership + sequence
// reconciliation (mig 0260 catalog).
//
// The India geography map is the authority for which region owns a district.
// SalesRegion.districts remains the manually ordered FIELD TRAVEL sequence:
// ordering inside one region is preserved, but a district can never be saved
// in a region that contradicts the geography map. A handful of district names
// exist in two states (Bilaspur HP/CG, Hamirpur HP/UP, Pratapgarh RJ/UP) — those
// names are allowed in each geography region and the customer's state picks the
// region when resolving a client.
import { cityKeysFor } from './geography-index';
import { regionCodeFromLabel, type GeoRegionCode, type GeoStateRecord } from './geography-parse';
import { canonicalStateKey, normalizeRegionState } from './state-key';

export interface GeoDistrictEntry {
  name: string;
  state: string;
  stateKey: string;
  regionCode: GeoRegionCode;
  latitude: number;
  longitude: number;
}

interface DistrictGeoIndex {
  entries: GeoDistrictEntry[];
  byPlain: Map<string, GeoDistrictEntry[]>;
  byKey: Map<string, GeoDistrictEntry[]>;
}

/** Old route spellings that the runtime alias table does not normalise. */
const EXTRA_ALIASES: Record<string, string> = {
  bametara: 'Bemetara',
  ganganagar: 'Sri Ganganagar',
  'saraikela kharsawan': 'Seraikela Kharsawan',
  sundargarh: 'Sundergarh',
  'east sikkim': 'Gangtok',
  thiruvallur: 'Tiruvallur',
  kancheepuram: 'Kanchipuram',
  'warangal urban': 'Warangal',
};

const INDEX_CACHE = new WeakMap<object, DistrictGeoIndex>();

function cleanRegionCodes(record: GeoStateRecord): GeoRegionCode[] {
  const out: GeoRegionCode[] = [];
  const add = (raw: unknown) => {
    const text = String(raw ?? '').trim();
    const code = /^R[1-4]$/i.test(text)
      ? (text.toUpperCase() as GeoRegionCode)
      : regionCodeFromLabel(text);
    if (code && !out.includes(code)) out.push(code);
  };
  for (const r of record.regions ?? []) add(r);
  for (const entry of record.payload ?? []) add(entry.regionCode ?? entry.region);
  return out;
}

function buildIndex(states: readonly GeoStateRecord[]): DistrictGeoIndex {
  const entries: GeoDistrictEntry[] = [];
  const byPlain = new Map<string, GeoDistrictEntry[]>();
  const byKey = new Map<string, GeoDistrictEntry[]>();
  const push = (map: Map<string, GeoDistrictEntry[]>, key: string, entry: GeoDistrictEntry) => {
    if (!key) return;
    const list = map.get(key) ?? [];
    if (!list.includes(entry)) list.push(entry);
    map.set(key, list);
  };
  for (const record of states) {
    const regions = cleanRegionCodes(record);
    if (!regions.length) continue;
    for (const item of record.payload ?? []) {
      const name = String(item?.city_hub?.name ?? '').replace(/\s+/g, ' ').trim();
      if (!name) continue;
      const codes = [item.regionCode ?? regionCodeFromLabel(item.region)].filter(Boolean) as GeoRegionCode[];
      for (const regionCode of codes.length ? codes : regions) {
        const entry: GeoDistrictEntry = {
          name,
          state: String(record.state ?? ''),
          stateKey: String(record.stateKey ?? ''),
          regionCode,
          latitude: Number(item?.city_hub?.latitude),
          longitude: Number(item?.city_hub?.longitude),
        };
        entries.push(entry);
        push(byPlain, normalizeRegionState(name), entry);
        for (const key of cityKeysFor(name)) push(byKey, key, entry);
      }
    }
  }
  return { entries, byPlain, byKey };
}

export function districtGeoIndex(states: readonly GeoStateRecord[]): DistrictGeoIndex {
  const cached = INDEX_CACHE.get(states);
  if (cached) return cached;
  const built = buildIndex(states);
  INDEX_CACHE.set(states, built);
  return built;
}

/** Every geography entry matching a district name (exact, alias, or old name). */
export function matchGeographyDistricts(raw: unknown, states: readonly GeoStateRecord[]): GeoDistrictEntry[] {
  const index = districtGeoIndex(states);
  const initialPlain = normalizeRegionState(raw);
  if (!initialPlain) return [];
  const alias = EXTRA_ALIASES[initialPlain];
  if (alias) {
    const exactAlias = index.byPlain.get(normalizeRegionState(alias));
    if (exactAlias?.length) return exactAlias;
  }
  const exact = index.byPlain.get(initialPlain);
  if (exact?.length) return exact;
  const out: GeoDistrictEntry[] = [];
  for (const key of cityKeysFor(raw)) {
    for (const entry of index.byKey.get(key) ?? []) {
      if (!out.includes(entry)) out.push(entry);
    }
  }
  return out;
}

/** Region codes the geography map allows for one district name. */
export function geographyRegionsForDistrict(raw: unknown, states: readonly GeoStateRecord[]): string[] {
  return [...new Set(matchGeographyDistricts(raw, states).map((e) => e.regionCode))].sort();
}

export function districtRegionMap(districts: readonly string[], states: readonly GeoStateRecord[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const d of districts) {
    const name = String(d ?? '').trim();
    if (!name) continue;
    out[name] = geographyRegionsForDistrict(name, states);
  }
  return out;
}

export interface ReconcileRegionInput {
  code: string;
  districts: string[];
  states: string[];
}

export interface ReconcileDistrictResult {
  regions: Record<string, string[]>;
  states: Record<string, string[]>;
  changedRegions: string[];
  changedStateRegions: string[];
  moved: Array<{ district: string; from: string; to: string }>;
  renamed: Array<{ from: string; to: string; region: string }>;
  duplicatesRemoved: Array<{ district: string; region: string }>;
  unmatched: Array<{ district: string; region: string }>;
}

interface QueuedMove {
  canonical: string;
  from: string;
  to: string;
  entry: GeoDistrictEntry;
}

const nameKey = (raw: unknown): string => normalizeRegionState(raw);

function hasName(list: readonly string[], name: string): boolean {
  const key = nameKey(name);
  return list.some((d) => nameKey(d) === key);
}

function coordFor(list: readonly string[], regionCode: string, index: DistrictGeoIndex): Array<[number, number] | null> {
  return list.map((name) => {
    const key = nameKey(name);
    const entry = index.byPlain.get(key)?.find((e) => e.regionCode === regionCode);
    if (!entry || !Number.isFinite(entry.latitude) || !Number.isFinite(entry.longitude)) return null;
    return [entry.latitude, entry.longitude];
  });
}

function distance(a: [number, number], b: [number, number]): number {
  const lat = (a[0] - b[0]) * 111;
  const lon = (a[1] - b[1]) * 111 * Math.cos(((a[0] + b[0]) / 2) * Math.PI / 180);
  return Math.sqrt(lat * lat + lon * lon);
}

/** Insert a moved district at the least-detour point of the destination tour. */
function insertByGeography(
  list: string[], name: string, entry: GeoDistrictEntry, regionCode: string, index: DistrictGeoIndex,
): void {
  const item: [number, number] | null = Number.isFinite(entry.latitude) && Number.isFinite(entry.longitude)
    ? [entry.latitude, entry.longitude] : null;
  if (!item || list.length === 0) { list.push(name); return; }
  const coords = coordFor(list, regionCode, index);
  let bestIndex = list.length;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let i = 0; i <= list.length; i++) {
    const prev = i > 0 ? coords[i - 1] : null;
    const next = i < list.length ? coords[i] : null;
    if (!prev && !next) continue;
    let cost: number;
    if (prev && next) cost = distance(prev, item) + distance(item, next) - distance(prev, next);
    else if (prev) cost = distance(prev, item);
    else cost = distance(item, next as [number, number]);
    if (cost < bestCost) { bestCost = cost; bestIndex = i; }
  }
  if (bestCost === Number.POSITIVE_INFINITY) list.push(name);
  else list.splice(bestIndex, 0, name);
}

function reconcileStates(
  input: readonly ReconcileRegionInput[],
  states: readonly GeoStateRecord[],
): Record<string, string[]> {
  const byRegion = new Map<string, string[]>();
  for (const record of states) {
    for (const code of cleanRegionCodes(record)) {
      const list = byRegion.get(code) ?? [];
      if (!list.some((s) => canonicalStateKey(s) === canonicalStateKey(record.state))) list.push(record.state);
      byRegion.set(code, list);
    }
  }
  const geoKeys = new Set(states.map((s) => canonicalStateKey(s.state)));
  const out: Record<string, string[]> = {};
  for (const region of input) {
    const wanted = new Set((byRegion.get(region.code) ?? []).map((s) => canonicalStateKey(s)));
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (raw: string, display?: string) => {
      const key = canonicalStateKey(raw);
      if (!key || seen.has(key)) return;
      seen.add(key);
      list.push(display ?? raw);
    };
    for (const state of region.states) {
      const key = canonicalStateKey(state);
      if (wanted.has(key)) {
        const geoName = states.find((s) => canonicalStateKey(s.state) === key)?.state ?? state;
        add(geoName, geoName);
      } else if (!geoKeys.has(key)) {
        add(state);
      }
    }
    for (const name of byRegion.get(region.code) ?? []) add(name);
    out[region.code] = list;
  }
  return out;
}

/**
 * Reconcile existing district lists against the geography map: keep the current
 * travel order, move misplaced districts to their geography region(s), fix old
 * spellings, remove duplicate aliases, and sync the state fallback lists.
 */
export function reconcileDistrictCatalog(
  input: readonly ReconcileRegionInput[],
  states: readonly GeoStateRecord[],
): ReconcileDistrictResult {
  const index = districtGeoIndex(states);
  const codes = input.map((r) => r.code);
  const regions: Record<string, string[]> = Object.fromEntries(codes.map((c) => [c, []]));
  const moved: ReconcileDistrictResult['moved'] = [];
  const renamed: ReconcileDistrictResult['renamed'] = [];
  const duplicatesRemoved: ReconcileDistrictResult['duplicatesRemoved'] = [];
  const unmatched: ReconcileDistrictResult['unmatched'] = [];
  const queue: QueuedMove[] = [];

  for (const region of input) {
    for (const raw of region.districts) {
      const matches = matchGeographyDistricts(raw, states);
      if (!matches.length) { unmatched.push({ district: raw, region: region.code }); continue; }
      const matchRegions = [...new Set(matches.map((m) => m.regionCode))];
      const keepHere = matchRegions.includes(region.code as GeoRegionCode);
      const targets = keepHere ? [region.code] : matchRegions;
      for (const target of targets) {
        if (!regions[target]) regions[target] = [];
        const pick = matches.find((m) => m.regionCode === target) ?? matches[0];
        const canonical = pick.name;
        if (canonical !== raw) renamed.push({ from: raw, to: canonical, region: target });
        if (target === region.code) {
          if (hasName(regions[target], canonical)) duplicatesRemoved.push({ district: canonical, region: target });
          else regions[target].push(canonical);
        } else {
          queue.push({ canonical, from: region.code, to: target, entry: pick });
          moved.push({ district: canonical, from: region.code, to: target });
        }
      }
    }
  }

  for (const code of codes) {
    const list = regions[code] ?? (regions[code] = []);
    for (const item of queue.filter((q) => q.to === code)) {
      if (hasName(list, item.canonical)) duplicatesRemoved.push({ district: item.canonical, region: code });
      else insertByGeography(list, item.canonical, item.entry, code, index);
    }
  }

  const nextStates = reconcileStates(input, states);
  const changedRegions = codes.filter((code) => {
    const before = input.find((r) => r.code === code)?.districts ?? [];
    return JSON.stringify(before) !== JSON.stringify(regions[code] ?? []);
  });
  const changedStateRegions = codes.filter((code) => {
    const before = input.find((r) => r.code === code)?.states ?? [];
    return JSON.stringify(before) !== JSON.stringify(nextStates[code] ?? []);
  });
  return {
    regions, states: nextStates, changedRegions, changedStateRegions,
    moved, renamed, duplicatesRemoved, unmatched,
  };
}
