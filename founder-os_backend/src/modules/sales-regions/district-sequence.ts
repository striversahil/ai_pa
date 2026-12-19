// district-sequence.ts — Sales Head saves each region's ordered district list.
//
// The UI requires TWO explicit confirmations before calling this endpoint; the
// API also refuses a call without `confirmed: true`. Saving updates every
// region row in ONE atomic batch with the audit row, recomputes every domestic
// client from its district, logs old → new region on each changed client trail,
// and busts region caches.
import { logInBatch, logStatement, type LogEntry } from '../../shared/core-log';
import { cacheDelPrefix } from '../../shared/cache';
import { canonicalRouteDistrict, districtLookupKey } from '../campaigns/route';
import { recomputeAllRegions, type ChangedCustomer } from './region-all';
import { loadGeoCatalog } from './geography-store';
import { geographyRegionsForDistrict } from './district-geography';
import type { GeoStateRecord } from './geography-parse';

export const REGION_CODES = ['R1', 'R2', 'R3', 'R4'] as const;

export class DistrictSequenceError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export function cleanDistrictList(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of list) {
    const rawName = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!rawName) continue;
    const name = canonicalRouteDistrict(rawName);
    const key = districtLookupKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export interface MovedDistrict { district: string; from: string; to: string }
export interface DistrictSequenceResult {
  ok: true;
  regions: Record<string, string[]>;
  changedRegions: string[];
  moved: MovedDistrict[];
  customers: number;
  estimates: number;
  quotes: number;
  orders: number;
}

type Db = D1Database;
type Actor = { id: string; name: string };

function validateInput(input: any, geoStates: readonly GeoStateRecord[]): Record<string, string[]> {
  if (input?.confirmed !== true) {
    throw new DistrictSequenceError('District sequence needs double confirmation before it can be saved', 400);
  }
  const source = input?.regions;
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new DistrictSequenceError('regions map is required', 400);
  }
  const unknown = Object.keys(source).filter((code) => !(REGION_CODES as readonly string[]).includes(code));
  if (unknown.length) throw new DistrictSequenceError(`unknown region ${unknown[0]}`, 400);
  const out: Record<string, string[]> = {};
  const owner = new Map<string, Set<string>>();
  for (const code of REGION_CODES) {
    const list = cleanDistrictList(source[code]);
    for (const district of list) {
      if (geoStates.length) {
        const allowed = geographyRegionsForDistrict(district, geoStates);
        if (!allowed.length) {
          throw new DistrictSequenceError(`"${district}" is not in the geography district map`, 400);
        }
        if (!allowed.includes(code)) {
          throw new DistrictSequenceError(
            `"${district}" belongs to ${allowed.join(', ')} in the geography map, not ${code}`, 400,
          );
        }
      }
      const key = districtLookupKey(district);
      const seen = owner.get(key);
      if (seen) {
        const allowed = geoStates.length ? geographyRegionsForDistrict(district, geoStates) : [];
        const bothAllowed = allowed.includes(code) && [...seen].every((prev) => allowed.includes(prev));
        if (!bothAllowed) {
          const prev = [...seen][0] ?? '';
          throw new DistrictSequenceError(`"${district}" is listed in both ${prev} and ${code}`, 400);
        }
        seen.add(code);
      } else {
        owner.set(key, new Set([code]));
      }
    }
    out[code] = list;
  }
  return out;
}

async function logCustomerRegionMoves(db: Db, changed: ChangedCustomer[], actor: Actor): Promise<void> {
  for (let i = 0; i < changed.length; i += 50) {
    const slice = changed.slice(i, i + 50);
    const stmts = slice.map((c) => logStatement(db, {
      domain: 'master-data',
      entityType: 'customer',
      entityId: c.id,
      refLabel: c.label,
      action: 'region-derived',
      eventType: 'customer.region_updated',
      actorId: actor.id,
      actorName: actor.name,
      source: 'UI',
      note: 'Sales region district sequence saved',
      changes: {
        fields: ['region'],
        before: { region: c.before },
        after: { region: c.after },
        source: 'district-sequence',
      },
    } satisfies LogEntry));
    await db.batch(stmts);
  }
}

export async function saveDistrictSequence(
  db: Db, prisma: any, input: any, actor: Actor,
): Promise<DistrictSequenceResult> {
  const geoStates = await loadGeoCatalog(db).catch(() => []);
  const next = validateInput(input, geoStates);
  const currentRows = await prisma.salesRegion.findMany({ orderBy: { order: 'asc' } });
  const current = new Map<string, string[]>();
  for (const row of (currentRows as any[]) ?? []) {
    let parsed: string[] = [];
    try { const v = JSON.parse(String(row?.districts ?? '[]')); parsed = Array.isArray(v) ? v.map(String) : []; } catch { parsed = []; }
    current.set(String(row.code), parsed);
  }
  const changedRegions = REGION_CODES.filter((code) => JSON.stringify(current.get(code) ?? []) !== JSON.stringify(next[code]));
  const moved: MovedDistrict[] = [];
  const addOwner = (map: Map<string, Set<string>>, key: string, code: string) => {
    const set = map.get(key) ?? new Set<string>();
    set.add(code);
    map.set(key, set);
  };
  const oldOwner = new Map<string, Set<string>>();
  for (const code of REGION_CODES) for (const d of current.get(code) ?? []) addOwner(oldOwner, districtLookupKey(d), code);
  const newOwner = new Map<string, Set<string>>();
  for (const code of REGION_CODES) for (const d of next[code]) addOwner(newOwner, districtLookupKey(d), code);
  const nameByKey = new Map<string, string>();
  for (const code of REGION_CODES) for (const d of next[code]) nameByKey.set(districtLookupKey(d), d);
  for (const [key, toSet] of newOwner) {
    const fromSet = oldOwner.get(key) ?? new Set<string>();
    for (const to of toSet) {
      for (const from of fromSet) if (from !== to) moved.push({ district: nameByKey.get(key) ?? key, from, to });
    }
  }
  // A district removed from all regions is also a move out of its old region.
  for (const [key, fromSet] of oldOwner) {
    if (newOwner.has(key)) continue;
    for (const from of fromSet) moved.push({ district: key, from, to: '' });
  }
  if (!changedRegions.length) {
    return { ok: true, regions: next, changedRegions: [], moved: [], customers: 0, estimates: 0, quotes: 0, orders: 0 };
  }

  const iso = new Date().toISOString();
  const stmts = changedRegions.map((code) =>
    db.prepare(`UPDATE "SalesRegion" SET districts = ?, updatedBy = ?, updatedAt = ? WHERE code = ?`)
      .bind(JSON.stringify(next[code]), actor.name, iso, code));
  const entry: LogEntry = {
    domain: 'sales',
    entityType: 'sales-region',
    entityId: 'district-sequence',
    refLabel: 'Sales region district sequence',
    action: 'district-sequence-saved',
    eventType: 'sales.region_district_sequence_updated',
    actorId: actor.id,
    actorName: actor.name,
    source: 'UI',
    changes: {
      before: Object.fromEntries(REGION_CODES.map((code) => [code, current.get(code) ?? []])),
      after: next,
      changedRegions,
      moved,
    },
  };
  await db.batch(logInBatch(db, stmts, entry));

  const rec = await recomputeAllRegions(db);
  if (rec.changed.length) await logCustomerRegionMoves(db, rec.changed, actor);
  await cacheDelPrefix('telecalling:dashboard').catch(() => {});
  await cacheDelPrefix('field-route-geom:').catch(() => {});
  return {
    ok: true,
    regions: next,
    changedRegions,
    moved,
    customers: rec.customers,
    estimates: rec.estimates,
    quotes: rec.quotes,
    orders: rec.orders,
  };
}
