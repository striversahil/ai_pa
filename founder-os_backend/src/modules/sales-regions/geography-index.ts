// geography-index.ts — pure lookup/resolution over the parsed India geography
// catalog (see geography-parse.ts). Keeps the parser under the 400-line rule.
import { districtLookupKey } from '../campaigns/route';
import { zoneForRegion } from '../customer-push/pure';
import { normalizeRegionState } from './state-key';
import {
  geoStateKey, regionCodeFromLabel,
  type GeoCityInfo, type GeoIndex, type GeoPincodeHit, type GeoRegionCode,
  type GeoStateRecord,
} from './geography-parse';

function cleanPincode(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, '').trim();
}

export function cityKeysFor(raw: unknown): string[] {
  const out = new Set<string>();
  const add = (value: string) => {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const norm = normalizeRegionState(text);
    if (norm) out.add(norm);
    const lookup = districtLookupKey(text);
    if (lookup) out.add(lookup);
  };
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  add(text);
  const paren = text.match(/^(.*?)\s*\((.*?)\)\s*$/);
  if (paren) {
    add(paren[1]);
    add(paren[2]);
  }
  return [...out];
}

export function buildGeoIndex(states: readonly GeoStateRecord[]): GeoIndex {
  const byState = new Map<string, GeoStateRecord>();
  const citiesByState = new Map<string, Map<string, GeoCityInfo>>();
  const cityAnywhere = new Map<string, GeoCityInfo[]>();
  const pincode = new Map<string, GeoPincodeHit>();
  for (const record of states) {
    byState.set(record.stateKey, record);
    const cityMap = new Map<string, GeoCityInfo>();
    for (const entry of record.payload) {
      const regionCode = entry.regionCode ?? regionCodeFromLabel(entry.region);
      if (!regionCode) continue;
      const info: GeoCityInfo = {
        name: entry.city_hub.name,
        stateKey: record.stateKey,
        state: record.state,
        regionCode,
        zone: zoneForRegion(regionCode),
        latitude: entry.city_hub.latitude,
        longitude: entry.city_hub.longitude,
        pincodes: entry.pincode_range,
      };
      for (const key of cityKeysFor(info.name)) {
        if (!cityMap.has(key)) cityMap.set(key, info);
        const list = cityAnywhere.get(key) ?? [];
        if (!list.some((x) => x.stateKey === info.stateKey && x.name === info.name)) list.push(info);
        cityAnywhere.set(key, list);
      }
      for (const pin of entry.pincode_range) {
        pincode.set(pin, {
          pincode: pin, stateKey: record.stateKey, state: record.state, city: info.name,
          regionCode, zone: info.zone, latitude: info.latitude, longitude: info.longitude,
        });
      }
    }
    citiesByState.set(record.stateKey, cityMap);
  }
  return { states: [...states], byState, citiesByState, cityAnywhere, pincode };
}

const indexCache = new WeakMap<readonly GeoStateRecord[], GeoIndex>();

/** Memoised index for a cached state array (same array identity per isolate). */
export function geoIndexFor(states: readonly GeoStateRecord[]): GeoIndex {
  const cached = indexCache.get(states);
  if (cached) return cached;
  const built = buildGeoIndex(states);
  indexCache.set(states, built);
  return built;
}

/** A state whose every geography city hub belongs to ONE region needs no district:
 *  the state alone resolves its region (no region conflict for that area). */
export function stateResolvesWithoutDistrict(
  record?: Pick<GeoStateRecord, 'isUniqueAmongRegion' | 'regions'> | null,
): boolean {
  return !!(record && record.isUniqueAmongRegion && record.regions.length === 1);
}

export function findGeoState(index: GeoIndex, state: unknown): GeoStateRecord | null {
  const key = geoStateKey(state);
  return key ? index.byState.get(key) ?? null : null;
}

export function matchGeoCity(index: GeoIndex, record: GeoStateRecord | null, district: unknown): GeoCityInfo | null {
  if (!record) return null;
  const maps = index.citiesByState.get(record.stateKey);
  if (!maps) return null;
  for (const key of cityKeysFor(district)) {
    const hit = maps.get(key);
    if (hit) return hit;
  }
  return null;
}

/** Unique region when a district name occurs in one region only (state blank). */
function matchGeoCityAnywhere(index: GeoIndex, district: unknown): { info: GeoCityInfo; record: GeoStateRecord } | null {
  for (const key of cityKeysFor(district)) {
    const hits = index.cityAnywhere.get(key) ?? [];
    if (hits.length === 0) continue;
    const regions = new Set(hits.map((h) => h.regionCode));
    if (regions.size !== 1) return null;
    const info = hits[0];
    const record = index.byState.get(info.stateKey) ?? null;
    return record ? { info, record } : null;
  }
  return null;
}

export function geoPincodeHit(index: GeoIndex, pincode: unknown): GeoPincodeHit | null {
  const pin = cleanPincode(pincode);
  return /^\d{6}$/.test(pin) ? index.pincode.get(pin) ?? null : null;
}

export function geoCitiesForState(index: GeoIndex, state: unknown): GeoCityInfo[] {
  const record = findGeoState(index, state);
  if (!record) return [];
  const seen = new Set<string>();
  const out: GeoCityInfo[] = [];
  for (const entry of record.payload) {
    const regionCode = entry.regionCode ?? regionCodeFromLabel(entry.region);
    if (!regionCode || seen.has(entry.city_hub.name.toLowerCase())) continue;
    seen.add(entry.city_hub.name.toLowerCase());
    out.push({
      name: entry.city_hub.name,
      stateKey: record.stateKey,
      state: record.state,
      regionCode,
      zone: zoneForRegion(regionCode),
      latitude: entry.city_hub.latitude,
      longitude: entry.city_hub.longitude,
      pincodes: entry.pincode_range,
    });
  }
  return out;
}

export interface GeoResolveResult {
  region: GeoRegionCode | '';
  via: 'city' | 'pincode' | 'state' | '';
  record?: GeoStateRecord;
  city?: GeoCityInfo;
  pincodeHit?: GeoPincodeHit;
}

/** Resolve region from state/city/pincode against the loaded geography index. */
export function resolveGeoRegion(
  index: GeoIndex,
  customer: { state?: unknown; district?: unknown; pincode?: unknown },
): GeoResolveResult {
  const record = findGeoState(index, customer?.state);
  const pin = geoPincodeHit(index, customer?.pincode);
  if (record) {
    const city = matchGeoCity(index, record, customer?.district);
    if (city) return { region: city.regionCode, via: 'city', record, city };
    if (pin && pin.stateKey === record.stateKey) {
      return { region: pin.regionCode, via: 'pincode', record, pincodeHit: pin };
    }
    if (stateResolvesWithoutDistrict(record)) {
      return { region: record.regions[0], via: 'state', record };
    }
    return { region: '', via: '', record };
  }
  if (pin) {
    const postState = index.byState.get(pin.stateKey);
    return { region: pin.regionCode, via: 'pincode', record: postState, pincodeHit: pin };
  }
  const any = matchGeoCityAnywhere(index, customer?.district);
  if (any) {
    return { region: any.info.regionCode, via: 'city', record: any.record, city: any.info };
  }
  return { region: '', via: '' };
}
