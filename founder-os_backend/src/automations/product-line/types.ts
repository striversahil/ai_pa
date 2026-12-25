// types.ts — product-line shapes (mirror: frontend/src/product-line/types.ts).
export interface ProductRow {
  id: string;
  category: string;
  name: string;
  aliases: string[];
  active: boolean;
  guideCount: number;
  rateCount: number;
  /** Lowest active quoted price (whole table, not a page). */
  bestPrice: number | null;
  /** Product media count (all scopes), for the catalogue badge. */
  attachmentCount: number;
}

export interface GuideRow {
  id: string;
  productId: string;
  attrKey: string;
  question: string;
  guideNote: string | null;
  sortOrder: number;
  isRequired: boolean;
  condition: Record<string, unknown> | null;
  /** Typed contract (mirrors the KypGuide columns; chat asks from these). */
  type?: string | null;
  enumJson?: string | null;
  minNum?: number | null;
  maxNum?: number | null;
  defaultValue?: string | null;
  active: boolean;
}

export interface VendorRow {
  id: string;
  name: string;
  contactPerson: string | null;
  contactPhone1: string | null;
  contactPhone2: string | null;
  location: string | null;
  address: string | null;
  yearEstablished: number | null;
  vendorType: string;
  active: boolean;
  rateCount: number;
}

export interface RateRow {
  id: string;
  vendorId: string;
  vendorName: string | null;
  vendorType: string | null;
  productId: string | null;
  productName: string | null;
  /** Product category (denormalised for the rates sheet). */
  category?: string | null;
  attrKey: string;
  attrValues: Record<string, string>;
  pricePerUnit: number | null;
  unit: string;
  discountPercent: number | null;
  baseRate: number | null;
  weightPerUnit: number | null;
  packageQty: string | null;
  packageDims: string | null;
  moq: string | null;
  deliveryDays: number | null;
  /** Schema v2 `delivery_time_max_days` (upper bound of a quoted range). */
  deliveryMaxDays: number | null;
  imageUrl: string | null;
  videoUrl: string | null;
  quotedAt: string;
  enquiryRef: string | null;
  notes: string | null;
  missingSpecs: string[] | null;
  active: boolean;
}

export interface ProductLineData {
  products: ProductRow[];
  guide: Record<string, GuideRow[]>;
  vendors: VendorRow[];
  /** COUNT(*) of every quote. The rows page via GET /api/product-line/rates. */
  rateTotal: number;
}

export interface ProductDetail {
  product: ProductRow & { createdAt: string };
  guide: GuideRow[];
  rates: RateRow[];
}

/** GET /api/product-line/products/:id — the dashboard detail header. */
export interface ProductSummary {
  product: ProductRow & { createdAt: string; activeRateCount: number };
  guide: GuideRow[];
}
