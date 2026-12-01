// spec-index.ts — typed mirror of `StockItem.attrValues` (same design as the
// Product Line VendorRateSpec index): one row per (item, spec key), text +
// numeric value, so `?spec=key:expr` filters run indexed at any scale.
// Writes ride ONE D1 batch with the item row.
import { prisma } from '../../shared/prisma-d1';
import { specIndexRows } from '../product-line/kyp-schema';
import {
  parseSpecFilters,
  specFilterSubquery as sharedSpecSubquery,
  type SpecFilter,
  type SpecOp,
} from '../../shared/spec-filter';

export { parseSpecFilters };
export type { SpecFilter, SpecOp };

const TABLE = 'StockItemSpec';

export interface SpecStatement { sql: string; params: unknown[] }

export function specIndexStatements(itemId: string, specs: Record<string, unknown>): SpecStatement[] {
  const stmts: SpecStatement[] = [{ sql: `DELETE FROM ${TABLE} WHERE itemId = ?`, params: [itemId] }];
  const now = new Date().toISOString();
  for (const row of specIndexRows(specs)) {
    stmts.push({
      sql: `INSERT INTO ${TABLE} (itemId, attrKey, valueText, valueNum, updatedAt) VALUES (?, ?, ?, ?, ?)`,
      params: [itemId, row.attrKey, row.valueText, row.valueNum, now],
    });
  }
  return stmts;
}

export function specFilterSubquery(filters: SpecFilter[]): { sql: string; params: unknown[] } | null {
  return sharedSpecSubquery(filters, TABLE, 'itemId');
}

export async function itemIdsMatchingSpecs(filters: SpecFilter[], limit = 5000): Promise<string[]> {
  const sub = specFilterSubquery(filters);
  if (!sub) return [];
  const rows = await (prisma as any).$queryRawUnsafe(
    `SELECT itemId FROM (${sub.sql}) LIMIT ${Math.max(1, Math.min(20000, Number(limit) || 5000))}`,
    ...sub.params,
  );
  return (rows ?? []).map((r: any) => String(r.itemId)).filter(Boolean);
}
