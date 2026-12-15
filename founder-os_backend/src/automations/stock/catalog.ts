// catalog.ts — the Product Line catalogue as the stock picker sees it.
// Reads the SAME live D1 catalogue the Product Line dashboard edits
// (`product-line/catalog-live.ts`, KV `product-line:catalog:v4`), so a new
// product/spec appears in stock without a deploy — nesting and conditional
// gates included, because stock enforces the same spec contract.
import { getLiveCatalog, type LiveCatalog, type LiveProduct } from '../product-line/catalog-live';
import { UNIT_ENUM } from '../product-line/kyp-schema';
import type { KypProduct } from '../product-line/kyp-catalog';

export interface StockCatalogProduct {
  id: string;
  key: string;
  label: string;
  category: string;
  aliases: string[];
  props: KypProduct['props'];
  required: string[];
  rules: KypProduct['rules'];
  /** Conditional field rules (required/optional/active/inactive). */
  conditions: LiveProduct['conditions'];
}

export interface StockCatalog {
  categories: string[];
  units: string[];
  products: StockCatalogProduct[];
}

export function slimProduct(p: LiveProduct): StockCatalogProduct {
  return {
    id: p.id,
    key: p.key,
    label: p.label,
    category: p.category,
    aliases: p.aliases ?? [],
    props: p.props ?? {},
    required: p.required ?? [],
    rules: p.rules ?? [],
    conditions: p.conditions ?? [],
  };
}

export async function getStockCatalog(): Promise<StockCatalog> {
  const cat: LiveCatalog = await getLiveCatalog();
  return {
    categories: cat.categories,
    units: [...UNIT_ENUM],
    products: cat.products.map(slimProduct),
  };
}

/** Resolve a picker/product reference from a write payload (id, key or label). */
export function findProduct(
  catalog: LiveCatalog,
  ref: { productItemId?: unknown; productKey?: unknown; productName?: unknown },
): LiveProduct | null {
  const id = String(ref.productItemId ?? '').trim();
  const key = String(ref.productKey ?? '').trim();
  const name = String(ref.productName ?? '').trim().toLowerCase();
  if (id) {
    const hit = catalog.products.find((p) => p.id === id || p.key === id);
    if (hit) return hit;
  }
  if (key) {
    const hit = catalog.products.find((p) => p.key === key);
    if (hit) return hit;
  }
  if (name) {
    const hit = catalog.products.find((p) => p.label.toLowerCase() === name || p.aliases.some((a) => a.toLowerCase() === name));
    if (hit) return hit;
  }
  return null;
}
