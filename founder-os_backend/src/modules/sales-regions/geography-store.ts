// geography-store.ts — persistence + caching for the Sales Controller's India
// state/city/pincode/region map (mig 0260).
//
// The whole catalog is 36 state rows (~550 KB total, largest ~23 KB) and is
// read through one cached key. Saving replaces all rows inside one D1 batch
// with the audit row (core_log), then invalidates the cache generation.
import { getD1Database } from '../../shared/prisma-d1';
import { cached, cacheDelPrefix } from '../../shared/cache';
import { logInBatch, type LogEntry } from '../../shared/core-log';
import {
  parseGeography, toGeoSummary, type GeoIndex, type GeoPincodeHit,
  type GeoRegionCode, type GeoStateRecord, type GeoStateSummary, type GeographyReport,
} from './geography-parse';
import { buildGeoIndex, geoIndexFor, geoPincodeHit } from './geography-index';

type Db = D1Database;
type Actor = { id: string; name: string };

export const GEO_CATALOG_KEY = 'sales-geo:catalog:v1';
const GEO_TTL_MS = 10 * 60 * 1000;

export class GeographyError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

function parseArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  try {
    const v = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(v) ? v as T[] : [];
  } catch { return []; }
}

function rowToState(row: any): GeoStateRecord {
  const payload = parseArray<any>(row?.payload);
  const regions = parseArray<GeoRegionCode>(row?.regions);
  return {
    stateKey: String(row?.stateKey ?? ''),
    state: String(row?.state ?? ''),
    rawState: String(row?.rawState ?? row?.state ?? ''),
    isUniqueAmongRegion: row?.isUniqueAmongRegion === 1 || row?.isUniqueAmongRegion === true,
    regions,
    payload,
    cityCount: Number(row?.cityCount ?? payload.length) || 0,
    pincodeCount: Number(row?.pincodeCount ?? 0) || 0,
    updatedAt: String(row?.updatedAt ?? ''),
    updatedBy: String(row?.updatedBy ?? ''),
  };
}

const EMPTY_CATALOG: GeoStateRecord[] = [];

/** Load the whole geography catalog (cached, cross-isolate invalidated). */
export async function loadGeoCatalog(db?: Db): Promise<GeoStateRecord[]> {
  return cached<GeoStateRecord[]>(GEO_CATALOG_KEY, GEO_TTL_MS, async () => {
    const d = db || getD1Database();
    if (!d?.prepare) return EMPTY_CATALOG;
    try {
      const res: any = await d.prepare(
        `SELECT stateKey, state, rawState, isUniqueAmongRegion, regions, cityCount, pincodeCount,
                payload, updatedAt, updatedBy
           FROM "SalesGeoState" ORDER BY state`,
      ).all();
      return (((res?.results ?? []) as any[]).map(rowToState)).filter((s) => s.stateKey && s.state);
    } catch {
      return EMPTY_CATALOG;
    }
  });
}

export async function loadGeoIndex(db?: Db): Promise<GeoIndex> {
  return geoIndexFor(await loadGeoCatalog(db));
}

export async function loadGeoSummary(db?: Db): Promise<{
  states: GeoStateSummary[];
  report: GeographyReport;
  updatedAt: string;
  updatedBy: string;
}> {
  const states = await loadGeoCatalog(db);
  const summaries = states.map(toGeoSummary);
  const zones = (codes: GeoRegionCode[]) => codes.map((c) => (c === 'R1' ? 'North' : c === 'R2' ? 'Central' : c === 'R3' ? 'East' : 'West & South'));
  const sharedStates = states.filter((s) => !s.isUniqueAmongRegion)
    .map((s) => ({ state: s.state, regions: s.regions, zones: zones(s.regions) }));
  const report: GeographyReport = {
    stateCount: summaries.length,
    cityCount: summaries.reduce((n, s) => n + s.cityCount, 0),
    pincodeCount: summaries.reduce((n, s) => n + s.pincodeCount, 0),
    uniqueStates: summaries.filter((s) => s.isUniqueAmongRegion).length,
    sharedStates,
    flagMismatches: [],
  };
  const latest = states.reduce((best, s) => (!best || String(s.updatedAt ?? '') > best ? String(s.updatedAt ?? '') : best), '');
  const updatedBy = states.find((s) => String(s.updatedAt ?? '') === latest)?.updatedBy ?? '';
  return { states: summaries, report, updatedAt: latest, updatedBy };
}

export async function lookupGeoPincode(db: Db | undefined, pincode: unknown): Promise<GeoPincodeHit | null> {
  const index = await loadGeoIndex(db);
  return geoPincodeHit(index, pincode);
}

export interface GeographySaveResult {
  ok: true;
  report: GeographyReport;
  states: GeoStateSummary[];
  updatedAt: string;
}

/** Validate + replace the whole geography catalog in one atomic batch. */
export async function saveGeography(db: Db, body: any, actor: Actor): Promise<GeographySaveResult> {
  if (body?.confirmed !== true) {
    throw new GeographyError('Confirm the geography map replace before saving', 400);
  }
  const input = body?.json !== undefined ? body.json : body?.states;
  const parsed = parseGeography(input);
  if (!parsed.ok) {
    throw new GeographyError(parsed.errors.slice(0, 8).join(' · '), 400);
  }
  const before = await loadGeoSummary(db);
  const iso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [db.prepare(`DELETE FROM "SalesGeoState"`)];
  for (const state of parsed.states) {
    stmts.push(db.prepare(
      `INSERT INTO "SalesGeoState"
        (stateKey, state, rawState, isUniqueAmongRegion, regions, cityCount, pincodeCount, payload, updatedAt, updatedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      state.stateKey,
      state.state,
      state.rawState,
      state.isUniqueAmongRegion ? 1 : 0,
      JSON.stringify(state.regions),
      state.cityCount,
      state.pincodeCount,
      JSON.stringify(state.payload),
      iso,
      actor.name,
    ));
  }
  const entry: LogEntry = {
    domain: 'sales',
    entityType: 'sales-region',
    entityId: 'geography-map',
    refLabel: 'India state/city/pincode geography map',
    action: 'geography-map-saved',
    eventType: 'sales.region_geography_updated',
    actorId: actor.id,
    actorName: actor.name,
    source: 'UI',
    changes: {
      before: {
        states: before.report.stateCount,
        cities: before.report.cityCount,
        pincodes: before.report.pincodeCount,
      },
      after: {
        states: parsed.report.stateCount,
        cities: parsed.report.cityCount,
        pincodes: parsed.report.pincodeCount,
        uniqueStates: parsed.report.uniqueStates,
        sharedStates: parsed.report.sharedStates,
        flagMismatches: parsed.report.flagMismatches,
      },
    },
  };
  await db.batch(logInBatch(db, stmts, entry));
  await cacheDelPrefix('sales-geo:').catch(() => {});
  await cacheDelPrefix('field-route-geom:').catch(() => {});
  return {
    ok: true,
    report: parsed.report,
    states: parsed.states.map(toGeoSummary),
    updatedAt: iso,
  };
}

export { buildGeoIndex };
