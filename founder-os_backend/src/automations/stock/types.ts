// types.ts — stock shapes. Every StockItem is a Product Line variant:
// one KYP product + validated spec values + one unit of measure.

export type MovementKind =
  | 'opening'
  | 'purchase-in'
  | 'sales-out'
  | 'transfer'
  | 'adjustment'
  | 'return-in'
  | 'scrap-out';

export const MOVEMENT_KINDS: MovementKind[] = [
  'opening',
  'purchase-in',
  'sales-out',
  'transfer',
  'adjustment',
  'return-in',
  'scrap-out',
];

export type StockStatus = 'out' | 'low' | 'ok';

export interface StockItemRow {
  id: string;
  sku: string;
  /** ProductItem.id (`pi_<product_key>`). */
  productItemId: string;
  /** KYP schema key (e.g. `milling_fabric`). */
  productKey: string;
  productName: string;
  category: string;
  brand: string;
  barcode: string;
  /** Unit of measure — one of UNIT_ENUM (product-line/kyp-schema). */
  unit: string;
  attrValues: Record<string, unknown>;
  specKey: string;
  specLabel: string;
  missingSpecs: string[];
  supplier: string;
  reorderLevel: number;
  minLevel: number;
  maxLevel: number;
  avgDailyConsumption: number;
  leadTimeDays: number;
  safetyFactor: number;
  moq: number;
  purchaseRate: number;
  saleRate: number;
  onHand: number;
  reserved: number;
  avgCost: number;
  lastMoveDay: string;
  imageUrl: string;
  notes: string;
  active: boolean;
}

export interface StockBalanceRow {
  locationId: string;
  locationName: string;
  qty: number;
}

export interface StockLine extends StockItemRow {
  available: number;
  stockValue: number;
  pendingToOrder: number;
  status: StockStatus;
  abc: 'A' | 'B' | 'C';
  deadDays: number;
}

export interface StockMovementRow {
  id: string;
  itemId: string;
  sku: string;
  productName: string;
  specLabel: string;
  day: string;
  kind: MovementKind;
  qty: number;
  uom: string;
  locationId: string;
  locationName: string;
  toLocationId: string;
  rate: number;
  status: 'approved' | 'pending';
  refType: string;
  refId: string;
  batchNo: string;
  note: string;
  createdBy: string;
  createdById: string;
  createdAt: string;
}

export interface StockLocationRow { id: string; name: string; code: string; kind: string; notes: string; active: boolean }

export interface StockLocationSummary extends StockLocationRow {
  skus: number;
  units: number;
  value: number;
}

export interface StockPlanning { leadTimeDays: number; safetyFactor: number; moq: number; source: string }

export interface StockOverview {
  generatedAt: string;
  day: string;
  items: number;
  units: number;
  value: number;
  out: number;
  low: number;
  ok: number;
  dead: number;
  incomplete: number;
  pendingAdjust: number;
  pendingToOrder: number;
  locations: number;
}

export interface StockItemDetail {
  item: StockLine;
  product: {
    id: string;
    key: string;
    label: string;
    category: string;
    props: Record<string, { type: string; label: string; enum?: string[]; min?: number; max?: number; gt?: number; minLen?: number; default?: unknown }>;
    required: string[];
  } | null;
  /** Live required-spec gaps (labels), recomputed against today's contract. */
  missing: string[];
  balances: StockBalanceRow[];
  movements: StockMovementRow[];
  reservations: { id: string; qty: number; refType: string; refId: string; status: string; day: string; createdBy: string }[];
}

export interface MovementLineInput {
  itemId?: string;
  productItemId?: string;
  productKey?: string;
  attrValues?: Record<string, unknown>;
  qty: number;
  rate?: number;
  unit?: string;
}

export interface PostMovementsInput {
  kind: MovementKind;
  day: string;
  locationId?: string;
  toLocationId?: string;
  refType?: string;
  refId?: string;
  batchNo?: string;
  note?: string;
  lines: MovementLineInput[];
}
