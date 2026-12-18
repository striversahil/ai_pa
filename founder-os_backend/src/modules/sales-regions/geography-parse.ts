// geography-parse.ts — pure parser, validator and resolver for the India
// state/city/pincode/region map pasted in the Sales Controller (mig 0260).
//
// `is_unique_among_region` from the paste is NEVER trusted: uniqueness is
// calculated from the distinct region values in the state's payload. A state
// with one region can resolve region from state alone; a shared state needs a
// matching city hub or pincode.
import { districtLookupKey } from '../campaigns/route';
import { regionForZone, zoneForRegion } from '../customer-push/pure';
import { canonicalStateKey, normalizeRegionState } from './state-key';

export type GeoRegionCode = 'R1' | 'R2' | 'R3' | 'R4';
const REGION_CODES: readonly GeoRegionCode[] = ['R1', 'R2', 'R3', 'R4'];

export interface GeoCityHub {
  name: string;
  latitude: number;
  longitude: number;
}

export interface GeoEntry {
  city_hub: GeoCityHub;
  pincode_range: string[];
  region: string;
  regionCode?: GeoRegionCode;
}

export interface GeoStateRecord {
  stateKey: string;
  state: string;
  rawState: string;
  isUniqueAmongRegion: boolean;
  regions: GeoRegionCode[];
  payload: GeoEntry[];
  cityCount: number;
  pincodeCount: number;
  updatedAt?: string;
  updatedBy?: string;
}

export interface GeoStateSummary {
  stateKey: string;
  state: string;
  isUniqueAmongRegion: boolean;
  regions: GeoRegionCode[];
  cityCount: number;
  pincodeCount: number;
}

export interface GeoCityInfo {
  name: string;
  stateKey: string;
  state: string;
  regionCode: GeoRegionCode;
  zone: string;
  latitude: number;
  longitude: number;
  pincodes: string[];
}

export interface GeoPincodeHit {
  pincode: string;
  stateKey: string;
  state: string;
  city: string;
  regionCode: GeoRegionCode;
  zone: string;
  latitude: number;
  longitude: number;
}

export interface GeoIndex {
  states: GeoStateRecord[];
  byState: Map<string, GeoStateRecord>;
  citiesByState: Map<string, Map<string, GeoCityInfo>>;
  cityAnywhere: Map<string, GeoCityInfo[]>;
  pincode: Map<string, GeoPincodeHit>;
}

export interface GeographyReport {
  stateCount: number;
  cityCount: number;
  pincodeCount: number;
  uniqueStates: number;
  sharedStates: Array<{ state: string; regions: GeoRegionCode[]; zones: string[] }>;
  flagMismatches: Array<{ state: string; provided: boolean; computed: boolean }>;
}

export interface GeographyParseResult {
  ok: boolean;
  errors: string[];
  states: GeoStateRecord[];
  report: GeographyReport;
}

export function geoStateDisplay(raw: unknown): string {
  return String(raw ?? '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function geoStateKey(raw: unknown): string {
  return canonicalStateKey(geoStateDisplay(raw));
}

export function normalizeGeoText(raw: unknown): string {
  return normalizeRegionState(raw);
}

function cleanPincode(raw: unknown): string {
  return String(raw ?? '').replace(/\s+/g, '').trim();
}

export function regionCodeFromLabel(raw: unknown): GeoRegionCode | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const byZone = regionForZone(text);
  if (byZone && REGION_CODES.includes(byZone as GeoRegionCode)) return byZone as GeoRegionCode;
  const key = normalizeRegionState(text);
  if (key === 'north') return 'R1';
  if (key === 'central') return 'R2';
  if (key === 'east') return 'R3';
  if (key === 'west and south' || key === 'south') return 'R4';
  return null;
}

function emptyReport(): GeographyReport {
  return { stateCount: 0, cityCount: 0, pincodeCount: 0, uniqueStates: 0, sharedStates: [], flagMismatches: [] };
}

/** Parse + validate the pasted geography JSON. Uniqueness is computed here. */
export function parseGeography(input: unknown): GeographyParseResult {
  const errors: string[] = [];
  let raw: unknown = input;
  if (typeof input === 'string') {
    try { raw = JSON.parse(input); } catch (e: any) {
      return { ok: false, errors: [`Invalid JSON: ${String(e?.message ?? e)}`], states: [], report: emptyReport() };
    }
  }
  if (!Array.isArray(raw)) {
    return { ok: false, errors: ['Expected a JSON array of state objects'], states: [], report: emptyReport() };
  }
  if (raw.length === 0) {
    return { ok: false, errors: ['The state list is empty'], states: [], report: emptyReport() };
  }

  const states: GeoStateRecord[] = [];
  const seenStates = new Set<string>();
  const pincodeOwner = new Map<string, string>();
  const report = emptyReport();
  const pushError = (message: string) => { if (errors.length < 60) errors.push(message); };

  raw.forEach((item: any, index: number) => {
    const where = `Item ${index + 1}`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      pushError(`${where}: expected a state object`);
      return;
    }
    const rawState = String(item.state ?? '').trim();
    const state = geoStateDisplay(rawState);
    const stateKey = geoStateKey(rawState);
    if (!state || !stateKey) {
      pushError(`${where}: state name is required`);
      return;
    }
    if (seenStates.has(stateKey)) {
      pushError(`${where}: duplicate state "${state}"`);
      return;
    }
    seenStates.add(stateKey);
    const payloadRaw = item.payload;
    if (!Array.isArray(payloadRaw) || payloadRaw.length === 0) {
      pushError(`${state}: payload must be a non-empty array of city hubs`);
      return;
    }
    const payload: GeoEntry[] = [];
    const regions = new Set<GeoRegionCode>();
    const seenCities = new Set<string>();
    let pincodeCount = 0;

    payloadRaw.forEach((entryRaw: any, entryIndex: number) => {
      const label = `${state} city ${entryIndex + 1}`;
      if (!entryRaw || typeof entryRaw !== 'object' || Array.isArray(entryRaw)) {
        pushError(`${label}: expected a city hub object`);
        return;
      }
      const hub = entryRaw.city_hub;
      const cityName = String(hub?.name ?? '').replace(/\s+/g, ' ').trim();
      if (!cityName) { pushError(`${label}: city_hub.name is required`); return; }
      const latitude = Number(hub?.latitude);
      const longitude = Number(hub?.longitude);
      if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) {
        pushError(`${label} (${cityName}): latitude must be a number between -90 and 90`);
        return;
      }
      if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) {
        pushError(`${label} (${cityName}): longitude must be a number between -180 and 180`);
        return;
      }
      const regionCode = regionCodeFromLabel(entryRaw.region);
      if (!regionCode) {
        pushError(`${label} (${cityName}): region must be North, Central, East or West & South`);
        return;
      }
      if (!Array.isArray(entryRaw.pincode_range)) {
        pushError(`${label} (${cityName}): pincode_range must be an array (may be empty for a new district)`);
        return;
      }
      const pins: string[] = [];
      const seenPins = new Set<string>();
      for (const pinRaw of entryRaw.pincode_range) {
        const pin = cleanPincode(pinRaw);
        if (!/^\d{6}$/.test(pin)) {
          pushError(`${label} (${cityName}): pincode "${pinRaw}" must be 6 digits`);
          continue;
        }
        if (seenPins.has(pin)) continue;
        seenPins.add(pin);
        const owner = pincodeOwner.get(pin);
        if (owner && owner !== `${stateKey}|${cityName}`) {
          pushError(`Pincode ${pin} appears in both ${owner.split('|')[1]} (${owner.split('|')[0]}) and ${cityName} (${state})`);
          continue;
        }
        pincodeOwner.set(pin, `${stateKey}|${cityName}`);
        pins.push(pin);
      }
      const cityKey = normalizeRegionState(cityName);
      if (seenCities.has(cityKey)) {
        pushError(`${state}: duplicate city hub "${cityName}"`);
        return;
      }
      seenCities.add(cityKey);
      regions.add(regionCode);
      pincodeCount += pins.length;
      payload.push({
        city_hub: { name: cityName, latitude, longitude },
        pincode_range: pins,
        region: zoneForRegion(regionCode) || String(entryRaw.region ?? '').trim(),
        regionCode,
      });
    });

    if (payload.length === 0) return;
    const regionList = [...regions].sort();
    const computedUnique = regionList.length === 1;
    if (typeof item.is_unique_among_region === 'boolean' && item.is_unique_among_region !== computedUnique) {
      report.flagMismatches.push({ state, provided: item.is_unique_among_region, computed: computedUnique });
    }
    const record: GeoStateRecord = {
      stateKey,
      state,
      rawState,
      isUniqueAmongRegion: computedUnique,
      regions: regionList,
      payload,
      cityCount: payload.length,
      pincodeCount,
    };
    states.push(record);
  });

  states.sort((a, b) => a.state.localeCompare(b.state));
  report.stateCount = states.length;
  report.cityCount = states.reduce((n, s) => n + s.cityCount, 0);
  report.pincodeCount = states.reduce((n, s) => n + s.pincodeCount, 0);
  report.uniqueStates = states.filter((s) => s.isUniqueAmongRegion).length;
  report.sharedStates = states
    .filter((s) => !s.isUniqueAmongRegion)
    .map((s) => ({ state: s.state, regions: s.regions, zones: s.regions.map((c) => zoneForRegion(c)) }));
  return { ok: errors.length === 0, errors, states, report };
}

export function toGeoSummary(record: GeoStateRecord): GeoStateSummary {
  return {
    stateKey: record.stateKey,
    state: record.state,
    isUniqueAmongRegion: record.isUniqueAmongRegion,
    regions: record.regions,
    cityCount: record.cityCount,
    pincodeCount: record.pincodeCount,
  };
}
