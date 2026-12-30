// list-query.ts — the Customer Master list, filtered/sorted/paged in SQL
// (founder paging standard 2026-11-21). Replaces the whole-book payload the
// browser used to filter: the screen now asks for one page of 50 plus COUNT
// totals, and the KPI tiles/filter options come from GROUP BY queries.
//
// Semantics mirror the retired client predicates (frontend master-data
// filters.ts `matchesFilters`/`matchesQuery`/`compareRows`/`summarizeRows`/
// `buildFilterOptions`) column for column — see the expressions below, which
// reproduce parse.ts `toCustomer` normalisation (trim, 'Unspecified' type,
// city fallback, inactive prefix, open review default).
import { cached, cacheDelPrefix } from '../../shared/cache';
import { likePattern, pagedQuery, searchClause, type Paged, type PageRequest } from '../../shared/paging';
import { cleanBlock, toCustomer } from './parse';
import { parseBusinessHistory } from './business-history';
import type { ExportCustomer } from './export-fields';
import { LIST_COLUMNS, LIVE_WHERE, lastAuditAt, listRegions, masterDb } from './store';
import { LOCATIONS_PREFIX } from './locations';
import type { MasterCustomer, MasterSummary } from './types';

export type CustomerSortKey = 'name' | 'region' | 'city' | 'type' | 'est' | 'lastEst' | 'so' | 'lastSo' | 'status';

export interface CustomerFilters {
  region: string;
  status: string;
  pipeline: string;
  typeBase: string;
  country: string;
  state: string;
  district: string;
  subArea: string;
  owner: string;
  /** '' | 'all' | 'open' | 'reviewed' | a confidence tier. */
  duplicates: string;
  hasEmail: boolean;
  hasPhone: boolean;
  hasGstin: boolean;
  hasPincode: boolean;
  sort: CustomerSortKey;
  dir: 'asc' | 'desc';
}

// ── Column expressions (toCustomer normalisation, in SQL) ────────────────────
const T = (col: string) => `TRIM(COALESCE(${col}, ''))`;
/** The label the record itself shows (`company || name`): `displayName` is the
 *  transformed `company-name` and falls back to `companyName` when blank. */
const NAME = `COALESCE(NULLIF(${T('displayName')}, ''), ${T('companyName')})`;
const TYPE_BASE = `COALESCE(NULLIF(${T('customerTypeBase')}, ''), 'Unspecified')`;
// The route-synced district is the ONLY district; Zoho city values are not read.
const DISTRICT = T('district');
const INACTIVE = `(LOWER(${T('status')}) LIKE 'inactive%')`;
const HAS_PHONE = `(${T('phonesJson')} NOT IN ('', '[]'))`;
const HAS_EMAIL = `(${T('emailsJson')} NOT IN ('', '[]'))`;
const REVIEW = `(CASE WHEN duplicateReview IN ('keep-master', 'ignored') THEN duplicateReview ELSE 'open' END)`;
const IS_DUP = `(${T('duplicateGroup')} <> '')`;
const NEVER_TOUCHED = `(COALESCE(estimateCount, 0) <= 0 AND COALESCE(salesOrderCount, 0) <= 0)`;

/** Search haystack — one write-maintained column (mig 0294), same fields as
 *  the retired multi-column scan. Phone digits still match via phonesJson. */
const SEARCH_COLUMNS = ['searchText'];

const SORT_SQL: Record<CustomerSortKey, string> = {
  name: `${NAME} COLLATE NOCASE`,
  region: `${T('region')} COLLATE NOCASE`,
  city: `${DISTRICT} COLLATE NOCASE`,
  type: `${TYPE_BASE} COLLATE NOCASE`,
  est: 'COALESCE(estimateCount, 0)',
  so: 'COALESCE(salesOrderCount, 0)',
  lastEst: `COALESCE(lastEstimateDate, '')`,
  lastSo: `COALESCE(lastSalesOrderDate, '')`,
  status: `(CASE WHEN ${INACTIVE} THEN 'Inactive' ELSE 'Active' END)`,
};

const truthy = (v: string | undefined) => v === '1' || v === 'true';

export function parseCustomerFilters(get: (key: string) => string | undefined): CustomerFilters {
  const s = (k: string) => String(get(k) ?? '').trim().slice(0, 120);
  const sort = s('sort') as CustomerSortKey;
  return {
    region: s('region'), status: s('status'), pipeline: s('pipeline'), typeBase: s('typeBase'),
    country: s('country'), state: s('state'), district: s('district'), subArea: s('subArea'), owner: s('owner'),
    duplicates: s('duplicates'),
    hasEmail: truthy(get('hasEmail')), hasPhone: truthy(get('hasPhone')),
    hasGstin: truthy(get('hasGstin')), hasPincode: truthy(get('hasPincode')),
    sort: sort in SORT_SQL ? sort : 'name',
    dir: s('dir') === 'desc' ? 'desc' : 'asc',
  };
}

/** WHERE parts for a filter set + search (mirrors client matchesFilters). */
export function customerWhere(f: Partial<CustomerFilters>, q: string): { where: string[]; binds: unknown[] } {
  const where: string[] = [LIVE_WHERE];
  const binds: unknown[] = [];
  const eq = (expr: string, v: string | undefined) => { if (v) { where.push(`${expr} = ?`); binds.push(v); } };
  // Region matches the company row OR any of its units (multi-region clients).
  if (f.region) {
    where.push(`(${T('region')} = ? OR EXISTS (SELECT 1 FROM "CustomerUnit" cu WHERE cu.customerId = core_customer.id AND cu.region = ?))`);
    binds.push(f.region, f.region);
  }
  if (f.status === 'Inactive') where.push(INACTIVE);
  else if (f.status === 'Active') where.push(`NOT ${INACTIVE}`);
  eq(T('pipelineStage'), f.pipeline);
  // Multi-type clients match ANY of their types, never just the primary.
  if (f.typeBase) {
    where.push(`(${TYPE_BASE} = ? OR instr(COALESCE(${T('customerTypesJson')}, ''), ?) > 0)`);
    binds.push(f.typeBase, `"${f.typeBase}"`);
  }
  eq(T('country'), f.country);
  eq(T('state'), f.state);
  // Route-synced district column is the canonical district.
  eq(DISTRICT, f.district);
  eq(T('subArea'), f.subArea);
  eq(T('owner'), f.owner);
  if (f.hasEmail) where.push(HAS_EMAIL);
  if (f.hasPhone) where.push(HAS_PHONE);
  if (f.hasGstin) where.push(`${T('gstin')} <> ''`);
  if (f.hasPincode) where.push(`${T('pincode')} <> ''`);
  if (f.duplicates) {
    where.push(IS_DUP);
    if (f.duplicates === 'open') where.push(`${REVIEW} = 'open'`);
    else if (f.duplicates === 'reviewed') where.push(`${REVIEW} <> 'open'`);
    else if (f.duplicates !== 'all') eq(T('duplicateConfidence'), f.duplicates);
  }
  // A numeric token also matches phone digits ("98765-43210" → 9876543210).
  const search = searchClause(SEARCH_COLUMNS, q, (word) => {
    const d = word.replace(/\D/g, '');
    return d.length >= 3 ? { sql: `phonesJson LIKE ? ESCAPE '\\'`, binds: [likePattern(d)] } : null;
  });
  if (search.sql) { where.push(search.sql); binds.push(...search.binds); }
  return { where, binds };
}

function orderBy(f: Pick<CustomerFilters, 'sort' | 'dir'>): string {
  const dir = f.dir === 'desc' ? 'DESC' : 'ASC';
  return `${SORT_SQL[f.sort] ?? SORT_SQL.name} ${dir}, ${NAME} COLLATE NOCASE ASC, id ASC`;
}

/** One page of the book + the COUNT total for the same filters. */
export async function listCustomersPaged(req: PageRequest, f: CustomerFilters): Promise<Paged<MasterCustomer>> {
  const { where, binds } = customerWhere(f, req.q);
  const page = await pagedQuery<any>(masterDb(), {
    select: LIST_COLUMNS, from: 'core_customer', where, binds, orderBy: orderBy(f),
  }, req);
  const rows = page.rows.map(toCustomer);
  const ids = rows.map((r) => r.id).filter(Boolean);
  if (ids.length) {
    const db = masterDb();
    const res: any = await db.prepare(
      `SELECT customerId, DISTINCT_REGION AS region FROM (
         SELECT customerId, TRIM(region) AS DISTINCT_REGION FROM "CustomerUnit"
          WHERE customerId IN (${ids.map(() => '?').join(',')}) AND TRIM(region) <> ''
       ) GROUP BY customerId, DISTINCT_REGION`,
    ).bind(...ids).all().catch(() => ({ results: [] }));
    const map = new Map<string, string[]>();
    for (const r of (res?.results ?? []) as any[]) {
      const cid = String(r.customerId ?? '');
      const region = String(r.region ?? '');
      if (!cid || !region) continue;
      map.set(cid, [...(map.get(cid) ?? []), region]);
    }
    for (const row of rows) row.unitRegions = map.get(row.id) ?? [];
  }
  return { ...page, rows };
}

/** Every row matching the filters — the download ("exactly what the filters
 *  show"). A download, not a list screen, so it is not paged. Extra columns
 *  are selected only when the chosen field depth needs them (notes, history,
 *  additional information), so the default query is unchanged. */
export async function exportCustomers(
  f: CustomerFilters,
  q: string,
  needs: { extra: boolean; history: boolean } = { extra: false, history: false },
): Promise<ExportCustomer[]> {
  const { where, binds } = customerWhere(f, q);
  const extraColumns = [needs.extra ? 'extraJson' : '', needs.history ? 'business_history' : '']
    .filter(Boolean).join(', ');
  const res = await masterDb()
    .prepare(
      `SELECT ${LIST_COLUMNS}${extraColumns ? ', ' + extraColumns : ''}
         FROM core_customer WHERE ${where.join(' AND ')}
        ORDER BY ${orderBy(f)} LIMIT 20000`,
    )
    .bind(...binds).all();
  return ((res?.results ?? []) as any[]).map((row) => {
    const customer = toCustomer(row) as ExportCustomer;
    customer.notes = cleanBlock(row?.notes, 2000);
    if (needs.extra) {
      try {
        const extra = JSON.parse(String(row?.extraJson ?? '') || '{}');
        customer.extra = extra && typeof extra === 'object' && !Array.isArray(extra) ? extra : {};
      } catch {
        customer.extra = {};
      }
    }
    if (needs.history) customer.businessHistory = parseBusinessHistory(row?.business_history);
    return customer;
  });
}

/** Duplicate-review rows for one region (the review tab groups them). */
export async function listDuplicateRows(region: string): Promise<MasterCustomer[]> {
  const { where, binds } = customerWhere({ region, duplicates: 'all' }, '');
  const res = await masterDb()
    .prepare(`SELECT ${LIST_COLUMNS} FROM core_customer WHERE ${where.join(' AND ')} ORDER BY duplicateGroup, displayName COLLATE NOCASE`)
    .bind(...binds).all();
  return ((res?.results ?? []) as any[]).map(toCustomer);
}

const SUMMARY_PREFIX = 'master:summary:v1:';
const SUMMARY_TTL_MS = 5 * 60 * 1000;

export async function invalidateMasterSummaries(): Promise<void> {
  try { await cacheDelPrefix(SUMMARY_PREFIX); } catch { /* best-effort */ }
  // The form pickers read the same book — a write that changes a city or a
  // state must re-seed them with the summary.
  try { await cacheDelPrefix(LOCATIONS_PREFIX); } catch { /* best-effort */ }
}

const sortedText = (rows: any[]) => rows.map((r) => String(r.v ?? '')).filter(Boolean).sort((a, b) => a.localeCompare(b));

/** Header + region tabs (whole book) and the region-scoped KPI tiles and
 *  filter options (mirrors client summarizeRows/buildFilterOptions). */
export async function getMasterSummary(region: string, state: string, country = ''): Promise<MasterSummary> {
  return cached(`${SUMMARY_PREFIX}${region}|${country}|${state}`, SUMMARY_TTL_MS, async () => {
    const db = masterDb();
    const scope = customerWhere({ region }, '');
    const W = scope.where.join(' AND ');
    const b = scope.binds;
    const distinct = (expr: string, extra = '', extraBinds: unknown[] = []) =>
      db.prepare(`SELECT DISTINCT ${expr} AS v FROM core_customer WHERE ${W}${extra}`).bind(...b, ...extraBinds);
    const [byRegion, tiles, dups, types, countries, states, districts, subAreas, owners, pipelines] = await db.batch([
      db.prepare(
        `SELECT region AS r, COUNT(DISTINCT id) AS n FROM (
           SELECT id, ${T('region')} AS region FROM core_customer WHERE ${LIVE_WHERE} AND ${T('region')} <> ''
           UNION ALL
           SELECT cu.customerId AS id, TRIM(cu.region) AS region
             FROM "CustomerUnit" cu JOIN core_customer c ON c.id = cu.customerId
            WHERE ${LIVE_WHERE} AND TRIM(cu.region) <> ''
         ) GROUP BY region`,
      ),
      db.prepare(
        `SELECT COUNT(*) AS total, SUM(${INACTIVE}) AS inactive, SUM(${NEVER_TOUCHED}) AS neverTouched,
                SUM(COALESCE(salesOrderCount, 0) > 0) AS withOrders, SUM(NOT ${HAS_PHONE}) AS noPhone,
                SUM(NOT ${HAS_EMAIL}) AS noEmail, SUM(${T('gstin')} = '') AS noGstin, SUM(${T('pincode')} = '') AS noPincode
           FROM core_customer WHERE ${W}`,
      ).bind(...b),
      db.prepare(
        `SELECT COUNT(*) AS groups, COALESCE(SUM(open), 0) AS openGroups FROM (
           SELECT ${T('duplicateGroup')} AS g, MAX(${REVIEW} = 'open') AS open
             FROM core_customer WHERE ${W} AND ${IS_DUP} GROUP BY g)`,
      ).bind(...b),
      distinct(TYPE_BASE),
      distinct(T('country')),
      // No country picked → no state list: geography opens country first.
      country ? distinct(T('state'), ` AND ${T('country')} = ?`, [country]) : distinct(T('state'), ' AND 0'),
      // No state picked → no district list; the route-synced district is the
      // only district vocabulary (country scopes it too).
      state
        ? distinct(DISTRICT, ` AND ${T('state')} = ?` + (country ? ` AND ${T('country')} = ?` : ''), country ? [state, country] : [state])
        : distinct(DISTRICT, ' AND 0'),
      distinct(T('subArea')),
      distinct(T('owner')),
      distinct(T('pipelineStage')),
    ]);
    const counts: Record<string, number> = {};
    for (const r of ((byRegion as any)?.results ?? []) as any[]) {
      const n = Number(r.n) || 0;
      if (r.r) counts[String(r.r)] = n;
    }
    const totalRow: any = await db.prepare(`SELECT COUNT(*) AS n FROM core_customer WHERE ${LIVE_WHERE}`).first().catch(() => null);
    const total = Number(totalRow?.n ?? 0) || 0;
    const t = (((tiles as any)?.results ?? [])[0] ?? {}) as any;
    const d = (((dups as any)?.results ?? [])[0] ?? {}) as any;
    const scopedTotal = Number(t.total) || 0;
    const rowsOf = (x: any) => ((x as any)?.results ?? []) as any[];
    const [regions, updatedAt] = await Promise.all([listRegions(), lastAuditAt()]);
    return {
      updatedAt,
      regions,
      total,
      byRegion: counts,
      regionIds: Object.keys(counts).sort(),
      summary: {
        total: scopedTotal,
        inactive: Number(t.inactive) || 0,
        active: scopedTotal - (Number(t.inactive) || 0),
        neverTouched: Number(t.neverTouched) || 0,
        withOrders: Number(t.withOrders) || 0,
        duplicateGroups: Number(d.groups) || 0,
        duplicateOpenGroups: Number(d.openGroups) || 0,
        noPhone: Number(t.noPhone) || 0,
        noEmail: Number(t.noEmail) || 0,
        noGstin: Number(t.noGstin) || 0,
        noPincode: Number(t.noPincode) || 0,
      },
      options: {
        types: sortedText(rowsOf(types)),
        countries: sortedText(rowsOf(countries)),
        states: country ? sortedText(rowsOf(states)) : [],
        districts: state ? sortedText(rowsOf(districts)) : [],
        subAreas: sortedText(rowsOf(subAreas)),
        owners: sortedText(rowsOf(owners)),
        pipelines: sortedText(rowsOf(pipelines)),
      },
    };
  });
}
