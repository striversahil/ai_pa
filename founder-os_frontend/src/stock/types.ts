// types.ts — Stock API shapes (mirror of automations/stock/types.ts).
import type { Paged } from "@/lib/paging";
export type { Paged };

export type MovementKind = 'opening' | 'purchase-in' | 'sales-out' | 'transfer' | 'adjustment' | 'return-in' | 'scrap-out';
export type StockStatus = 'out' | 'low' | 'ok';

export const MOVEMENT_KINDS: MovementKind[] = [
  'opening', 'purchase-in', 'sales-out', 'transfer', 'adjustment', 'return-in', 'scrap-out',
];

export interface StockItem {
  id: string; sku: string; productItemId: string; productKey: string; productName: string;
  category: string; brand: string; barcode: string; unit: string;
  attrValues: Record<string, unknown>; specKey: string; specLabel: string; missingSpecs: string[];
  supplier: string; reorderLevel: number; minLevel: number; maxLevel: number;
  avgDailyConsumption: number; leadTimeDays: number; safetyFactor: number; moq: number;
  purchaseRate: number; saleRate: number; onHand: number; reserved: number; avgCost: number;
  lastMoveDay: string; imageUrl: string; notes: string; active: boolean;
}

export interface StockLine extends StockItem {
  available: number; stockValue: number; pendingToOrder: number;
  status: StockStatus; abc: 'A' | 'B' | 'C'; deadDays: number;
}

export interface StockOverview {
  generatedAt: string; day: string; items: number; units: number; value: number;
  out: number; low: number; ok: number; dead: number; incomplete: number;
  pendingAdjust: number; pendingToOrder: number; locations: number;
}

export interface StockMovement {
  id: string; itemId: string; sku: string; productName: string; specLabel: string;
  day: string; kind: MovementKind; qty: number; uom: string;
  locationId: string; locationName: string; toLocationId: string; rate: number;
  status: 'approved' | 'pending'; refType: string; refId: string; batchNo: string;
  note: string; createdBy: string; createdById: string; createdAt: string;
}

export interface StockLocation { id: string; name: string; code: string; kind: string; notes: string; active: boolean }
export interface StockLocationSummary extends StockLocation { skus: number; units: number; value: number }

export interface StockBalance { locationId: string; locationName: string; qty: number }
export interface StockReservation { id: string; qty: number; refType: string; refId: string; status: string; day: string; createdBy: string }

export interface ProductProp {
  type: string; label: string; enum?: string[]; min?: number; max?: number; gt?: number; minLen?: number; default?: unknown;
}

export interface CatalogProduct {
  id: string; key: string; label: string; category: string; aliases: string[];
  props: Record<string, ProductProp>; required: string[];
  rules: { whenKey: string; whenValue: unknown; key: string; min?: number; max?: number }[];
  /** Conditional field rules (required/optional/active/inactive). */
  conditions?: { key: string; whenKey: string; op: string; whenValue?: string; whenValues?: string[]; effect: string }[];
}

export interface StockCatalog { categories: string[]; units: string[]; products: CatalogProduct[] }

export interface StockItemDetail {
  item: StockLine;
  product: { id: string; key: string; label: string; category: string; props: Record<string, ProductProp>; required: string[] } | null;
  missing: string[];
  balances: StockBalance[];
  movements: StockMovement[];
  reservations: StockReservation[];
}

export interface MovementLineInput {
  itemId?: string; productItemId?: string; productKey?: string;
  attrValues?: Record<string, unknown>; qty: number; rate?: number; unit?: string;
}

export interface PostMovementsInput {
  kind: MovementKind; day: string; locationId?: string; toLocationId?: string;
  refType?: string; refId?: string; batchNo?: string; note?: string; lines: MovementLineInput[];
}

export interface StockItemQuery {
  category?: string; product?: string; status?: string; sort?: string;
  incomplete?: string; inactive?: string; location?: string; spec?: string[];
}

export interface MovementQuery {
  kind?: string; itemId?: string; location?: string; status?: string; from?: string; to?: string;
}

export type StockPage<T> = Paged<T>;
