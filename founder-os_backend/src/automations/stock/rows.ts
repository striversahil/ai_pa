// rows.ts — D1 row → API shape (no business logic).
import type { StockItemRow, StockMovementRow } from './types';

export function jsonObject(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  try {
    const v = JSON.parse(String(raw));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function jsonArray(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String);
  try {
    const v = JSON.parse(String(raw));
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

const str = (v: unknown): string => (v == null ? '' : String(v));
const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function mapItemRow(r: any): StockItemRow {
  return {
    id: str(r.id),
    sku: str(r.sku),
    productItemId: str(r.productItemId),
    productKey: str(r.productKey),
    productName: str(r.productName),
    category: str(r.category),
    brand: str(r.brand),
    barcode: str(r.barcode),
    unit: str(r.unit) || 'pcs',
    attrValues: jsonObject(r.attrValues),
    specKey: str(r.specKey),
    specLabel: str(r.specLabel),
    missingSpecs: jsonArray(r.missingSpecs),
    supplier: str(r.supplier),
    reorderLevel: num(r.reorderLevel),
    minLevel: num(r.minLevel),
    maxLevel: num(r.maxLevel),
    avgDailyConsumption: num(r.avgDailyConsumption),
    leadTimeDays: num(r.leadTimeDays),
    safetyFactor: num(r.safetyFactor),
    moq: num(r.moq),
    purchaseRate: num(r.purchaseRate),
    saleRate: num(r.saleRate),
    onHand: num(r.onHand),
    reserved: num(r.reserved),
    avgCost: num(r.avgCost),
    lastMoveDay: str(r.lastMoveDay),
    imageUrl: str(r.imageUrl),
    notes: str(r.notes),
    active: Number(r.active ?? 1) !== 0,
  };
}

export function mapMovementRow(r: any): StockMovementRow {
  return {
    id: str(r.id),
    itemId: str(r.itemId),
    sku: str(r.sku),
    productName: str(r.productName),
    specLabel: str(r.specLabel),
    day: str(r.day),
    kind: str(r.kind) as StockMovementRow['kind'],
    qty: num(r.qty),
    uom: str(r.uom),
    locationId: str(r.locationId),
    locationName: str(r.locationName),
    toLocationId: str(r.toLocationId),
    rate: num(r.rate),
    status: str(r.status) === 'pending' ? 'pending' : 'approved',
    refType: str(r.refType),
    refId: str(r.refId),
    batchNo: str(r.batchNo),
    note: str(r.note),
    createdBy: str(r.createdBy),
    createdById: str(r.createdById),
    createdAt: str(r.createdAt),
  };
}
