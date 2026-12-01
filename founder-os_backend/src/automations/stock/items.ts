// items.ts — stock variants: create, edit, resolve-or-create.
//
// A StockItem IS a Product Line variant: `productItemId` (pi_<key>) + typed
// `attrValues` validated against the LIVE KYP contract (catalog-live), one unit
// of measure, and a canonical `specKey` that makes (product, specs) unique.
// Required specs must be answered — a half-specified item cannot move stock.
import { prisma } from '../../shared/prisma-d1';
import { getLiveCatalog, type LiveCatalog, type LiveProduct } from '../product-line/catalog-live';
import { UNIT_ENUM, validateSpecsFor } from '../product-line/kyp-schema';
import { findProduct } from './catalog';
import { invalidateStock } from './cache';
import { canonicalSpecKey, specLabelFor } from './pure';
import { generateSku } from './sku';
import { jsonObject, mapItemRow } from './rows';
import { specIndexStatements } from './spec-index';
import type { StockItemRow } from './types';

export const ITEM_COLUMNS =
  'id, sku, productItemId, productKey, productName, category, brand, barcode, unit, attrValues, ' +
  'specKey, specLabel, missingSpecs, supplier, reorderLevel, minLevel, maxLevel, avgDailyConsumption, ' +
  'leadTimeDays, safetyFactor, moq, purchaseRate, saleRate, onHand, reserved, avgCost, lastMoveDay, ' +
  'imageUrl, notes, active';

const now = () => new Date().toISOString();
const numOr = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const nonNeg = (v: unknown): number => Math.max(0, numOr(v, 0));

export interface PlanningDefaults { leadTimeDays: number; safetyFactor: number; moq: number }

export async function planningDefaults(): Promise<PlanningDefaults> {
  const row = await (prisma as any).setting.findUnique({ where: { key: 'stock:planning' } }).catch(() => null);
  let p: any = {};
  try { p = row?.value ? JSON.parse(String(row.value)) : {}; } catch { p = {}; }
  return {
    leadTimeDays: numOr(p.leadTimeDays, 0),
    safetyFactor: numOr(p.safetyFactor, 0),
    moq: numOr(p.moq, 0),
  };
}

export function validateUnit(unit: unknown): string {
  const u = String(unit ?? '').trim() || 'pcs';
  if (!(UNIT_ENUM as readonly string[]).includes(u)) {
    throw new Error(`unit must be one of ${UNIT_ENUM.join(', ')}`);
  }
  return u;
}

export async function loadItemRow(id: string): Promise<StockItemRow | null> {
  const rows = await (prisma as any).$queryRawUnsafe(`SELECT ${ITEM_COLUMNS} FROM StockItem WHERE id = ?`, String(id));
  const row = (rows ?? [])[0];
  return row ? mapItemRow(row) : null;
}

export async function findVariant(productItemId: string, specKey: string): Promise<StockItemRow | null> {
  const rows = await (prisma as any).$queryRawUnsafe(
    `SELECT ${ITEM_COLUMNS} FROM StockItem WHERE productItemId = ? AND specKey = ? LIMIT 1`,
    String(productItemId), String(specKey),
  );
  const row = (rows ?? [])[0];
  return row ? mapItemRow(row) : null;
}

function productFrom(catalog: LiveCatalog, ref: any): LiveProduct {
  const product = findProduct(catalog, ref ?? {});
  if (!product) throw new Error('product not found in the Product Line catalogue');
  return product;
}

/** Typecheck + require every schema-required spec (labels in the error). */
export function checkSpecs(product: LiveProduct, raw: unknown): Record<string, unknown> {
  const check = validateSpecsFor(product, raw);
  if (check.errors.length) throw new Error(check.errors.map((e) => e.message).join('; '));
  if (check.missing.length) {
    const labels = check.missing.map((k) => product.props[k]?.label ?? k);
    throw new Error(`missing required specs: ${labels.join(', ')}`);
  }
  return check.specs as Record<string, unknown>;
}

export async function createStockItem(input: any, _actor = ''): Promise<StockItemRow> {
  const catalog = await getLiveCatalog();
  const product = productFrom(catalog, input);
  const specs = checkSpecs(product, input?.attrValues ?? input?.specs ?? {});
  const unit = validateUnit(input?.unit);
  const specKey = canonicalSpecKey(specs);
  const specLabel = specLabelFor(product.props, specs);
  const existing = await findVariant(product.id, specKey);
  if (existing) throw new Error(`this product + specs already exists as ${existing.sku}`);
  const planning = await planningDefaults();
  const sku = await generateSku(product.key);
  const id = `stk_${sku.toLowerCase().replace(/-/g, '_')}`;
  const iso = now();
  const brand = String(specs.brand ?? input?.brand ?? '').trim();
  const row = {
    sku,
    productName: product.label,
    category: product.category,
    brand,
    barcode: String(input?.barcode ?? '').trim(),
    unit,
    unitPurchase: String(input?.unitPurchase ?? '').trim(),
    unitFactor: Math.max(1, numOr(input?.unitFactor, 1)),
    purchaseRate: nonNeg(input?.purchaseRate),
    saleRate: nonNeg(input?.saleRate),
    supplier: String(input?.supplier ?? '').trim(),
    reorderLevel: nonNeg(input?.reorderLevel),
    minLevel: nonNeg(input?.minLevel),
    maxLevel: nonNeg(input?.maxLevel),
    avgDailyConsumption: nonNeg(input?.avgDailyConsumption),
    leadTimeDays: nonNeg(input?.leadTimeDays ?? planning.leadTimeDays),
    safetyFactor: nonNeg(input?.safetyFactor ?? planning.safetyFactor),
    moq: nonNeg(input?.moq ?? planning.moq),
    imageUrl: String(input?.imageUrl ?? '').trim(),
    notes: String(input?.notes ?? '').slice(0, 1000),
    active: input?.active !== false,
  };
  const sql =
    'INSERT INTO StockItem (id, sku, productName, category, brand, barcode, unit, unitPurchase, unitFactor, ' +
    'purchaseRate, saleRate, supplier, reorderLevel, minLevel, maxLevel, avgDailyConsumption, leadTimeDays, ' +
    'safetyFactor, moq, imageUrl, notes, active, createdAt, updatedAt, productItemId, productKey, attrValues, ' +
    'specKey, specLabel, missingSpecs, onHand, reserved, avgCost, lastMoveDay) ' +
    'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';
  const params = [
    id, row.sku, row.productName, row.category, row.brand, row.barcode, row.unit, row.unitPurchase, row.unitFactor,
    row.purchaseRate, row.saleRate, row.supplier, row.reorderLevel, row.minLevel, row.maxLevel, row.avgDailyConsumption,
    row.leadTimeDays, row.safetyFactor, row.moq, row.imageUrl, row.notes, row.active ? 1 : 0, iso, iso,
    product.id, product.key, JSON.stringify(specs), specKey, specLabel, '[]', 0, 0, 0, '',
  ];
  const stmts = [{ sql, params }, ...specIndexStatements(id, specs)];
  await (prisma as any).batch(stmts);
  await invalidateStock();
  const created = await loadItemRow(id);
  if (!created) throw new Error('stock item could not be read back');
  return created;
}

async function movementCount(itemId: string): Promise<number> {
  const rows = await (prisma as any).$queryRawUnsafe('SELECT COUNT(*) AS n FROM StockMovement WHERE itemId = ?', String(itemId));
  return Number((rows ?? [])[0]?.n ?? 0);
}

export async function updateStockItem(id: string, input: any): Promise<StockItemRow> {
  const item = await loadItemRow(id);
  if (!item) throw new Error('stock item not found');
  const patch: Record<string, unknown> = {};
  for (const f of ['barcode', 'supplier', 'imageUrl', 'notes']) {
    if (input?.[f] !== undefined) patch[f] = String(input[f]).trim();
  }
  for (const f of ['purchaseRate', 'saleRate', 'reorderLevel', 'minLevel', 'maxLevel', 'avgDailyConsumption', 'leadTimeDays', 'safetyFactor', 'moq']) {
    if (input?.[f] !== undefined) patch[f] = nonNeg(input[f]);
  }
  if (input?.active !== undefined) patch.active = input.active !== false ? 1 : 0;
  let specs: Record<string, unknown> | null = null;
  if (input?.attrValues !== undefined || input?.specs !== undefined) {
    const moves = await movementCount(id);
    if (moves > 0) throw new Error('specs are locked once movements exist — create a new variant instead');
    const catalog = await getLiveCatalog();
    const product = catalog.products.find((p) => p.id === item.productItemId || p.key === item.productKey);
    if (!product) throw new Error('product not found in the Product Line catalogue');
    specs = checkSpecs(product, input?.attrValues ?? input?.specs);
    patch.attrValues = JSON.stringify(specs);
    patch.specKey = canonicalSpecKey(specs);
    patch.specLabel = specLabelFor(product.props, specs);
    patch.brand = String((specs as any).brand ?? item.brand).trim();
    const clash = await findVariant(item.productItemId, String(patch.specKey));
    if (clash && clash.id !== item.id) throw new Error(`this product + specs already exists as ${clash.sku}`);
  }
  if (input?.unit !== undefined) {
    const moves = await movementCount(id);
    if (moves > 0) throw new Error('unit is locked once movements exist');
    patch.unit = validateUnit(input.unit);
  }
  const iso = now();
  patch.updatedAt = iso;
  const keys = Object.keys(patch);
  const stmts = [{
    sql: `UPDATE StockItem SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
    params: [...keys.map((k) => patch[k]), item.id],
  }];
  if (specs) stmts.push(...specIndexStatements(item.id, specs));
  await (prisma as any).batch(stmts);
  await invalidateStock();
  const updated = await loadItemRow(item.id);
  if (!updated) throw new Error('stock item could not be read back');
  return updated;
}

/**
 * Find-or-create the variant a movement line names. The movement drawer sends
 * the product + typed specs, so posting stock can never invent an item outside
 * the Product Line contract.
 */
export async function resolveOrCreateVariant(ref: any, actor = ''): Promise<{ item: StockItemRow; created: boolean }> {
  const catalog = await getLiveCatalog();
  const product = productFrom(catalog, {
    productItemId: ref?.productItemId,
    productKey: ref?.productKey,
    productName: ref?.productName,
  });
  const raw = ref?.attrValues ?? ref?.specs ?? {};
  const specs = checkSpecs(product, raw);
  const specKey = canonicalSpecKey(specs);
  const existing = await findVariant(product.id, specKey);
  if (existing) return { item: existing, created: false };
  try {
    const item = await createStockItem({ ...ref, productItemId: product.id, productKey: product.key, attrValues: specs }, actor);
    return { item, created: true };
  } catch (e: any) {
    // A concurrent post may have created the same variant — reuse it.
    const again = await findVariant(product.id, specKey);
    if (again) return { item: again, created: false };
    throw e;
  }
}

export { jsonObject };
