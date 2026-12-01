// service.ts — reads: paged inventory, one variant, movements ledger, overview.
// All filtering/sorting/paging is SQL (never a capped in-memory slice), so the
// sheet stays honest at thousands of variants.
import { cached } from '../../shared/cache';
import { getD1Database } from '../../shared/prisma-d1';
import { pageResult, parsePageQuery, pagedQuery, searchClause, type Paged } from '../../shared/paging';
import { getLiveCatalog } from '../product-line/catalog-live';
import { validateSpecsFor } from '../product-line/kyp-schema';
import { STOCK_ABC_KEY, STOCK_OVERVIEW_KEY } from './cache';
import { ITEM_COLUMNS, loadItemRow } from './items';
import { abcClass, deadDays, pendingToOrder, stockStatus } from './pure';
import { mapItemRow, mapMovementRow } from './rows';
import { parseSpecFilters, specFilterSubquery, type SpecFilter } from './spec-index';
import type { StockBalanceRow, StockItemDetail, StockItemRow, StockLine, StockMovementRow, StockOverview } from './types';

const ALIASED = ITEM_COLUMNS.split(',').map((c) => `i.${c.trim()}`).join(', ');
const AV = '(i.onHand - i.reserved)';
// Public sort keys are the sheet's headers; the extras keep the older names working.
const TARGET = 'CASE WHEN i.maxLevel > 0 THEN i.maxLevel ELSE i.reorderLevel * 2 END';
const PENDING = `CASE WHEN ${TARGET} > 0 AND ${AV} < ${TARGET} THEN ${TARGET} - ${AV} ELSE 0 END`;
const SORTS: Record<string, string> = {
  sku: 'i.sku ASC',
  product: 'i.productName ASC, i.specLabel ASC, i.sku ASC',
  name: 'i.productName ASC, i.specLabel ASC, i.sku ASC',
  onhand: `${AV} DESC, i.sku ASC`,
  urgency: `${AV} ASC, i.sku ASC`,
  value: '(i.onHand * i.avgCost) DESC, i.sku ASC',
  moved: 'i.lastMoveDay DESC, i.sku ASC',
  lastMove: "CASE WHEN i.lastMoveDay = '' THEN '' ELSE i.lastMoveDay END ASC, i.sku ASC",
  pending: `${PENDING} DESC, i.sku ASC`,
  status: `CASE WHEN ${AV} <= 0 THEN 0 WHEN ${AV} <= i.reorderLevel THEN 1 ELSE 2 END ASC, ${AV} ASC, i.sku ASC`,
};

export interface ItemQuery {
  page: number; limit: number; offset: number; q: string;
  category: string; productKey: string; status: string; sort: string;
  incomplete: boolean; includeInactive: boolean; locationId: string;
  specFilters: SpecFilter[];
}

export function parseItemQuery(url: URL): ItemQuery {
  const p = parsePageQuery((k) => url.searchParams.get(k) ?? undefined);
  return {
    ...p,
    category: String(url.searchParams.get('category') ?? '').trim().slice(0, 80),
    productKey: String(url.searchParams.get('product') ?? '').trim().slice(0, 80),
    status: String(url.searchParams.get('status') ?? '').trim().toLowerCase(),
    sort: SORTS[String(url.searchParams.get('sort') ?? 'sku')] ? String(url.searchParams.get('sort')) : 'sku',
    incomplete: url.searchParams.get('incomplete') === '1',
    includeInactive: url.searchParams.get('inactive') === '1',
    locationId: String(url.searchParams.get('location') ?? '').trim().slice(0, 80),
    specFilters: parseSpecFilters(url.searchParams.getAll('spec')),
  };
}

function itemWhere(q: ItemQuery): { where: string[]; binds: unknown[] } {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (!q.includeInactive) where.push('i.active = 1');
  if (q.category) { where.push('i.category = ?'); binds.push(q.category); }
  if (q.productKey) { where.push('i.productKey = ?'); binds.push(q.productKey); }
  if (q.locationId) {
    where.push('i.id IN (SELECT itemId FROM StockBalance WHERE locationId = ? AND qty <> 0)');
    binds.push(q.locationId);
  }
  if (q.incomplete) where.push("i.missingSpecs <> '[]'");
  if (q.status === 'out') where.push(`${AV} <= 0`);
  else if (q.status === 'low') where.push(`${AV} > 0 AND ${AV} <= i.reorderLevel`);
  else if (q.status === 'ok') where.push(`${AV} > i.reorderLevel`);
  else if (q.status === 'reorder' || q.status === 'attention') where.push(`${AV} <= i.reorderLevel`);
  const search = searchClause(['i.sku', 'i.productName', 'i.specLabel', 'i.brand', 'i.supplier', 'i.barcode'], q.q);
  if (search.sql) { where.push(search.sql); binds.push(...search.binds); }
  const sub = specFilterSubquery(q.specFilters);
  if (sub) { where.push(`i.id IN (${sub.sql})`); binds.push(...sub.params); }
  return { where, binds };
}

export async function getAbcMap(): Promise<Record<string, 'A' | 'B' | 'C'>> {
  return cached<Record<string, 'A' | 'B' | 'C'>>(STOCK_ABC_KEY, 10 * 60_000, async () => {
    const db = getD1Database();
    const res = await db.prepare(
      'SELECT id, (onHand * avgCost) AS value FROM StockItem WHERE active = 1 AND onHand > 0 AND avgCost > 0',
    ).all();
    const list = ((res?.results ?? []) as any[]).map((r) => ({ id: String(r.id), value: Number(r.value) || 0 }));
    list.sort((a, b) => b.value - a.value);
    const total = list.reduce((s, r) => s + r.value, 0);
    const out: Record<string, 'A' | 'B' | 'C'> = {};
    let cum = 0;
    for (const r of list) {
      cum += r.value;
      out[r.id] = total > 0 ? abcClass(cum / total) : 'C';
    }
    return out;
  });
}

export function toLine(item: StockItemRow, abc: 'A' | 'B' | 'C', today: string): StockLine {
  const available = Math.round((item.onHand - item.reserved) * 1e6) / 1e6;
  return {
    ...item,
    available,
    stockValue: Math.round(item.onHand * item.avgCost * 100) / 100,
    pendingToOrder: pendingToOrder(available, item.maxLevel, item.reorderLevel, item.moq),
    status: stockStatus(available, item.reorderLevel),
    abc,
    deadDays: deadDays(item.lastMoveDay, today),
  };
}

export async function listItems(q: ItemQuery): Promise<Paged<StockLine>> {
  const { where, binds } = itemWhere(q);
  const page = await pagedQuery<any>(getD1Database(), {
    select: ALIASED,
    from: 'StockItem i',
    where,
    binds,
    orderBy: SORTS[q.sort] ?? SORTS.sku,
  }, q);
  const [abc, today] = [await getAbcMap(), new Date().toISOString().slice(0, 10)];
  return pageResult(page.rows.map((r) => toLine(mapItemRow(r), abc[String(r.id)] ?? 'C', today)), page.total, page);
}

/** CSV export of the SAME filter set (no page, hard cap 5,000 rows). */
export async function exportItems(q: ItemQuery): Promise<StockLine[]> {
  const { where, binds } = itemWhere(q);
  const db = getD1Database();
  const conds = where.filter(Boolean);
  const res = await db.prepare(
    `SELECT ${ALIASED} FROM StockItem i${conds.length ? ` WHERE ${conds.join(' AND ')}` : ''} ORDER BY ${SORTS[q.sort] ?? SORTS.sku} LIMIT 5000`,
  ).bind(...binds).all();
  const abc = await getAbcMap();
  const today = new Date().toISOString().slice(0, 10);
  return ((res?.results ?? []) as any[]).map((r) => toLine(mapItemRow(r), abc[String(r.id)] ?? 'C', today));
}

export async function getItemDetail(id: string): Promise<StockItemDetail> {
  const item = await loadItemRow(id);
  if (!item) throw new Error('stock item not found');
  const catalog = await getLiveCatalog();
  const product = catalog.products.find((p) => p.id === item.productItemId || p.key === item.productKey) ?? null;
  const missing = product
    ? validateSpecsFor(product, item.attrValues).missing.map((k) => product.props[k]?.label ?? k)
    : item.missingSpecs;
  const db = getD1Database();
  const [balanceRes, moveRes, rsvRes, abc] = await Promise.all([
    db.prepare('SELECT b.locationId, l.name AS locationName, b.qty FROM StockBalance b LEFT JOIN StockLocation l ON l.id = b.locationId WHERE b.itemId = ? ORDER BY l.name').bind(item.id).all(),
    db.prepare('SELECT m.*, i.sku, i.productName, i.specLabel, l.name AS locationName FROM StockMovement m LEFT JOIN StockItem i ON i.id = m.itemId LEFT JOIN StockLocation l ON l.id = m.locationId WHERE m.itemId = ? ORDER BY m.day DESC, m.createdAt DESC LIMIT 50').bind(item.id).all(),
    db.prepare("SELECT id, qty, refType, refId, status, day, createdBy FROM StockReservation WHERE itemId = ? AND status = 'open' ORDER BY day DESC LIMIT 30").bind(item.id).all(),
    getAbcMap(),
  ]);
  const balances: StockBalanceRow[] = ((balanceRes?.results ?? []) as any[]).map((r) => ({
    locationId: String(r.locationId), locationName: String(r.locationName ?? r.locationId), qty: Number(r.qty) || 0,
  }));
  const movements = ((moveRes?.results ?? []) as any[]).map(mapMovementRow);
  const reservations = ((rsvRes?.results ?? []) as any[]).map((r) => ({
    id: String(r.id), qty: Number(r.qty) || 0, refType: String(r.refType ?? ''), refId: String(r.refId ?? ''),
    status: String(r.status ?? ''), day: String(r.day ?? ''), createdBy: String(r.createdBy ?? ''),
  }));
  return {
    item: toLine(item, abc[item.id] ?? 'C', new Date().toISOString().slice(0, 10)),
    product: product ? { id: product.id, key: product.key, label: product.label, category: product.category, props: product.props as any, required: product.required } : null,
    missing, balances, movements, reservations,
  };
}

export interface MovementQuery { page: number; limit: number; offset: number; q: string; kind: string; itemId: string; locationId: string; status: string; from: string; to: string }

export function parseMovementQuery(url: URL): MovementQuery {
  const p = parsePageQuery((k) => url.searchParams.get(k) ?? undefined);
  return {
    ...p,
    kind: String(url.searchParams.get('kind') ?? '').trim(),
    itemId: String(url.searchParams.get('itemId') ?? '').trim(),
    locationId: String(url.searchParams.get('location') ?? '').trim(),
    status: String(url.searchParams.get('status') ?? '').trim(),
    from: String(url.searchParams.get('from') ?? '').trim(),
    to: String(url.searchParams.get('to') ?? '').trim(),
  };
}

export async function listMovements(q: MovementQuery): Promise<Paged<StockMovementRow>> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (q.kind) { where.push('m.kind = ?'); binds.push(q.kind); }
  if (q.itemId) { where.push('m.itemId = ?'); binds.push(q.itemId); }
  if (q.locationId) { where.push('(m.locationId = ? OR m.toLocationId = ?)'); binds.push(q.locationId, q.locationId); }
  if (q.status) { where.push('m.status = ?'); binds.push(q.status); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from)) { where.push('m.day >= ?'); binds.push(q.from); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to)) { where.push('m.day <= ?'); binds.push(q.to); }
  const search = searchClause(['i.sku', 'i.productName', 'i.specLabel', 'm.note', 'm.refId', 'm.batchNo'], q.q);
  if (search.sql) { where.push(search.sql); binds.push(...search.binds); }
  const page = await pagedQuery<any>(getD1Database(), {
    select: 'm.*, i.sku, i.productName, i.specLabel, l.name AS locationName',
    from: 'StockMovement m LEFT JOIN StockItem i ON i.id = m.itemId LEFT JOIN StockLocation l ON l.id = m.locationId',
    where, binds,
    orderBy: 'm.day DESC, m.createdAt DESC, m.id DESC',
  }, q);
  return pageResult(page.rows.map(mapMovementRow), page.total, page);
}

export async function getOverview(): Promise<StockOverview> {
  return cached<StockOverview>(STOCK_OVERVIEW_KEY, 60_000, async () => {
    const db = getD1Database();
    const [agg, extra] = await Promise.all([
      db.prepare(
        'WITH p AS (SELECT onHand, reserved, avgCost, maxLevel, reorderLevel, moq, lastMoveDay, missingSpecs, ' +
          'CASE WHEN maxLevel > 0 THEN maxLevel ELSE reorderLevel * 2 END AS target FROM StockItem WHERE active = 1) ' +
        'SELECT COUNT(*) AS items, COALESCE(SUM(onHand), 0) AS units, COALESCE(SUM(onHand * avgCost), 0) AS value, ' +
          'COALESCE(SUM(CASE WHEN onHand - reserved <= 0 THEN 1 ELSE 0 END), 0) AS out, ' +
          'COALESCE(SUM(CASE WHEN onHand - reserved > 0 AND onHand - reserved <= reorderLevel THEN 1 ELSE 0 END), 0) AS low, ' +
          "COALESCE(SUM(CASE WHEN lastMoveDay = '' OR lastMoveDay < date('now','-90 day') THEN 1 ELSE 0 END), 0) AS dead, " +
          "COALESCE(SUM(CASE WHEN missingSpecs <> '[]' THEN 1 ELSE 0 END), 0) AS incomplete, " +
          'COALESCE(SUM(CASE WHEN target > 0 AND onHand - reserved < target THEN ' +
            'CASE WHEN moq > 0 THEN CAST(((target - (onHand - reserved)) + moq - 1) / moq AS INTEGER) * moq ' +
            'ELSE (target - (onHand - reserved)) END ELSE 0 END), 0) AS pendingToOrder FROM p',
      ).all(),
      Promise.all([
        db.prepare('SELECT COUNT(*) AS n FROM StockLocation WHERE active = 1').all(),
        db.prepare("SELECT COUNT(*) AS n FROM StockMovement WHERE status = 'pending'").all(),
      ]),
    ]);
    const r = ((agg?.results ?? []) as any[])[0] ?? {};
    const items = Number(r.items ?? 0);
    const out = Number(r.out ?? 0);
    const low = Number(r.low ?? 0);
    return {
      generatedAt: new Date().toISOString(),
      day: new Date().toISOString().slice(0, 10),
      items, units: Number(r.units ?? 0), value: Number(r.value ?? 0),
      out, low, ok: Math.max(0, items - out - low),
      dead: Number(r.dead ?? 0), incomplete: Number(r.incomplete ?? 0),
      pendingAdjust: Number(((extra[1] as any)?.results ?? [])[0]?.n ?? 0),
      pendingToOrder: Math.round(Number(r.pendingToOrder ?? 0)),
      locations: Number(((extra[0] as any)?.results ?? [])[0]?.n ?? 0),
    };
  });
}
