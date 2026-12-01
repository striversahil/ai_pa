// spec-index.ts — typed mirror of `VendorRate.attrValues` for spec queries.
//
// Founder decision 2026-11-23: the spec document stays ONE JSON column
// (schema `specs`, D1 `VendorRate.attrValues`), and query speed comes from this
// index table — one row per (quote, spec key) with a text and a numeric value.
// That answers any spec query on any key in milliseconds without one index per
// product/key (366 keys x 103 products would be absurd), and keeps the JSON as
// the single truth:
//
//   SELECT rateId FROM VendorRateSpec
//   WHERE (attrKey = 'brand' AND valueText = 'PIX')
//      OR (attrKey = 'width_mm' AND valueNum BETWEEN 900 AND 1100)
//   GROUP BY rateId HAVING COUNT(DISTINCT attrKey) = 2;
//
// Writes are synced in ONE D1 batch with the quote row (see rate-specs.ts).
// The `?spec=` vocabulary itself lives in shared/spec-filter.ts (2026-12-01) so
// Stock speaks the same language against StockItemSpec.
import { prisma } from '../../shared/prisma-d1';
import { specIndexRows } from './kyp-schema';
import {
  parseSpecFilters,
  specFilterSubquery as sharedSpecSubquery,
  type SpecFilter,
  type SpecOp,
} from '../../shared/spec-filter';

export { parseSpecFilters };
export type { SpecFilter, SpecOp };

const TABLE = 'VendorRateSpec';

export interface SpecStatement {
  sql: string;
  params: unknown[];
}

/** DELETE + one INSERT per spec value, ready for `prisma.batch(...)`. */
export function specIndexStatements(rateId: string, specs: Record<string, unknown>): SpecStatement[] {
  const stmts: SpecStatement[] = [{ sql: `DELETE FROM ${TABLE} WHERE rateId = ?`, params: [rateId] }];
  const now = new Date().toISOString();
  for (const row of specIndexRows(specs)) {
    stmts.push({
      sql: `INSERT INTO ${TABLE} (rateId, attrKey, valueText, valueNum, updatedAt) VALUES (?, ?, ?, ?, ?)`,
      params: [rateId, row.attrKey, row.valueText, row.valueNum, now],
    });
  }
  return stmts;
}

export async function syncSpecIndex(rateId: string, specs: Record<string, unknown>): Promise<void> {
  const stmts = specIndexStatements(rateId, specs);
  if (!stmts.length) return;
  await (prisma as any).batch(stmts);
}

export async function clearSpecIndex(rateId: string): Promise<void> {
  await (prisma as any).$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE rateId = ?`, rateId);
}

/** `(rateId IN (…))` fragment for the rates list; null when there are no filters. */
export function specFilterSubquery(filters: SpecFilter[]): { sql: string; params: unknown[] } | null {
  return sharedSpecSubquery(filters, TABLE, 'rateId');
}

/** Quote ids matching every filter (used by the rates list + ad-hoc lookups). */
export async function rateIdsMatchingSpecs(filters: SpecFilter[], limit = 500): Promise<string[]> {
  const sub = specFilterSubquery(filters);
  if (!sub) return [];
  const rows = await (prisma as any).$queryRawUnsafe(
    `SELECT rateId FROM (${sub.sql}) LIMIT ${Math.max(1, Math.min(5000, Number(limit) || 500))}`,
    ...sub.params,
  );
  return (rows ?? []).map((r: any) => String(r.rateId)).filter(Boolean);
}
