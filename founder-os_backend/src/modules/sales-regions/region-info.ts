// region-info.ts — region catalog + customer/unit region lookups (split from
// region-sync.ts to keep both under the 400-line rule and let region-units.ts
// share them without a cycle).
import { getD1Database } from '../../shared/prisma-d1';
import { cacheDelPrefix } from '../../shared/cache';
import { invalidateDerivedEstimateCaches } from '../../shared/estimates-cache';
import { invalidateCrmFloorCache } from '../crm/store-parts/cache';
import { regionForCustomer as resolveCustomerRegion, type RegionCatalogRow } from './region-policy';
import { REGIONS as DEFAULT_REGIONS } from '../../automations/telecalling/regions';
import { fallbackDistrictsForRegion } from './regions';
import { loadGeoIndex } from './geography-store';

export type Db = any;
export const dbOf = (db?: Db): Db => db || getD1Database();
export const str = (v: unknown) => String(v ?? '');

function parseStates(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((s) => String(s)).filter(Boolean);
  try { const v = JSON.parse(String(raw ?? '[]')); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}

export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export async function all<T = any>(db: Db, sql: string, binds: unknown[] = []): Promise<T[]> {
  try { const res = await db.prepare(sql).bind(...binds).all(); return (res?.results ?? []) as T[]; } catch { return []; }
}
export async function one<T = any>(db: Db, sql: string, binds: unknown[] = []): Promise<T | null> {
  try { return ((await db.prepare(sql).bind(...binds).first()) as T) ?? null; } catch { return null; }
}

/** Live region catalog (DB rows, bundled taxonomy fallback). */
export async function loadRegionCatalog(db?: Db): Promise<RegionCatalogRow[]> {
  const d = dbOf(db);
  const rows = await all<any>(d, `SELECT code, states, districts, active FROM "SalesRegion" ORDER BY "order"`);
  if (rows.length) {
    return rows.map((r) => ({
      code: str(r.code), states: parseStates(r.states), districts: parseStates(r.districts),
      active: r.active !== 0 && r.active !== false,
    }));
  }
  return DEFAULT_REGIONS.map((r) => ({
    code: r.id, states: r.states, districts: fallbackDistrictsForRegion(r.id), active: true,
  }));
}

/** Region for one customer location (district-first for India, geography map
 *  when the district sequence has no match, state fallback for non-domestic). */
export async function regionForCustomer(
  db: Db | undefined,
  customer: { country?: unknown; state?: unknown; district?: unknown; pincode?: unknown },
): Promise<string> {
  const [catalog, geo] = await Promise.all([
    loadRegionCatalog(db),
    loadGeoIndex(db).catch(() => null),
  ]);
  return resolveCustomerRegion(customer, catalog, geo ?? undefined);
}

/** The client's canonical state fields. With a unitId, geography/region come
 *  from the unit itself (never the company default — units own their region). */
export interface CustomerRegionInfo {
  customerId: string; region: string; state: string; district: string; country: string;
  unitId: string; unitName: string;
}

export async function customerRegionInfo(
  db: Db | undefined, customerId: string, unitId = '',
): Promise<CustomerRegionInfo | null> {
  if (!customerId) return null;
  const d = dbOf(db);
  const [catalog, geo] = await Promise.all([
    loadRegionCatalog(d),
    loadGeoIndex(d).catch(() => null),
  ]);
  const uid = str(unitId).trim();
  if (uid) {
    const unit = await one<any>(d,
      `SELECT id, name, country, state, district, pincode FROM "CustomerUnit" WHERE id = ? AND customerId = ? LIMIT 1`,
      [uid, customerId]);
    if (unit) {
      const region = resolveCustomerRegion(
        { country: unit.country, state: unit.state, district: unit.district, pincode: unit.pincode },
        catalog, geo ?? undefined,
      );
      return {
        customerId, region, state: str(unit.state), district: str(unit.district), country: str(unit.country),
        unitId: str(unit.id), unitName: str(unit.name),
      };
    }
  }
  const row = await one<any>(d, `SELECT id, country, state, district, pincode, region FROM core_customer WHERE id = ? LIMIT 1`, [customerId]);
  if (!row) return null;
  const region = resolveCustomerRegion(
    { country: row.country, state: row.state, district: row.district, pincode: row.pincode },
    catalog,
    geo ?? undefined,
  );
  return {
    customerId: str(row.id), region, state: str(row.state),
    district: str(row.district), country: str(row.country), unitId: '', unitName: '',
  };
}

/** Per-customer unit region map (id → region/name) for propagation passes. */
export async function unitRegionsForCustomer(
  d: Db, customerId: string, catalog?: RegionCatalogRow[], geo?: Awaited<ReturnType<typeof loadGeoIndex>> | null,
): Promise<Map<string, { region: string; name: string }>> {
  const [cat, g] = catalog && geo !== undefined
    ? [catalog, geo]
    : await Promise.all([catalog ?? loadRegionCatalog(d), geo !== undefined ? geo : loadGeoIndex(d).catch(() => null)]);
  const rows = await all<any>(d,
    `SELECT id, name, country, state, district, pincode FROM "CustomerUnit" WHERE customerId = ?`, [customerId]);
  const out = new Map<string, { region: string; name: string }>();
  for (const u of rows) {
    const region = resolveCustomerRegion(
      { country: u.country, state: u.state, district: u.district, pincode: u.pincode },
      cat, g ?? undefined,
    );
    out.set(str(u.id), { region, name: str(u.name) });
  }
  return out;
}

export async function bustRegionCaches(): Promise<void> {
  await invalidateDerivedEstimateCaches().catch(() => {});
  await invalidateCrmFloorCache().catch(() => {});
  await cacheDelPrefix('telecalling:dashboard').catch(() => {});
}
