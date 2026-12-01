// ─────────────────────────────────────────────────────────────────────────────
// shared/spec-filter.ts — the ONE `?spec=key:expr` vocabulary (Product Line +
// Stock). Extracted from product-line/spec-index.ts 2026-12-01 so both domains
// speak the same query language against their own typed spec index table.
//
//   ?spec=brand:PIX            eq
//   ?spec=width_mm:>=1000      gte
//   ?spec=width_mm:900..1100   between (numeric)
//   ?spec=material:in:ss,gi    in
// Multiple `spec` params are ANDed (each key must match).
// ─────────────────────────────────────────────────────────────────────────────

export type SpecOp = 'eq' | 'in' | 'gte' | 'lte' | 'between';

export interface SpecFilter {
  key: string;
  op: SpecOp;
  values: string[];
  nums: number[];
}

const KEY_RE = /^[a-z0-9_]{1,64}$/;
const num = (v: string): number => Number(v);

/** Parse repeatable `spec` query values; malformed entries are skipped. */
export function parseSpecFilters(raw: unknown): SpecFilter[] {
  const list = Array.isArray(raw) ? raw : raw == null || raw === '' ? [] : [raw];
  const out: SpecFilter[] = [];
  for (const entry of list.slice(0, 12)) {
    const text = String(entry);
    const i = text.indexOf(':');
    if (i <= 0) continue;
    const key = text.slice(0, i).trim().toLowerCase();
    if (!KEY_RE.test(key)) continue;
    const expr = text.slice(i + 1).trim();
    if (!expr) continue;
    if (expr.startsWith('>=')) out.push({ key, op: 'gte', values: [expr.slice(2)], nums: [num(expr.slice(2))] });
    else if (expr.startsWith('<=')) out.push({ key, op: 'lte', values: [expr.slice(2)], nums: [num(expr.slice(2))] });
    else if (expr.includes('..')) {
      const [a, b] = expr.split('..');
      out.push({ key, op: 'between', values: [a, b], nums: [num(a), num(b)] });
    } else if (expr.toLowerCase().startsWith('in:')) {
      const vals = expr.slice(3).split(',').map((v) => v.trim()).filter(Boolean);
      if (vals.length) out.push({ key, op: 'in', values: vals, nums: vals.map(num) });
    } else out.push({ key, op: 'eq', values: [expr], nums: [num(expr)] });
  }
  return out.filter((f) => (f.op === 'eq' || f.op === 'in' ? f.values.every((v) => v !== '') : f.nums.every((n) => Number.isFinite(n))));
}

/**
 * `(idColumn IN (…))` sub-select for a list query; null when no filters.
 * `table` must be a constant (never user input).
 */
export function specFilterSubquery(
  filters: SpecFilter[],
  table: string,
  idColumn: string,
): { sql: string; params: unknown[] } | null {
  if (!filters.length) return null;
  const alts: string[] = [];
  const params: unknown[] = [];
  for (const f of filters) {
    if (f.op === 'eq') {
      alts.push('(attrKey = ? AND valueText = ?)');
      params.push(f.key, f.values[0]);
    } else if (f.op === 'in') {
      alts.push(`(attrKey = ? AND valueText IN (${f.values.map(() => '?').join(',')}))`);
      params.push(f.key, ...f.values);
    } else if (f.op === 'between') {
      alts.push('(attrKey = ? AND valueNum BETWEEN ? AND ?)');
      params.push(f.key, f.nums[0], f.nums[1]);
    } else {
      alts.push(`(attrKey = ? AND valueNum ${f.op === 'gte' ? '>=' : '<='} ?)`);
      params.push(f.key, f.nums[0]);
    }
  }
  return {
    sql: `SELECT ${idColumn} FROM ${table} WHERE ${alts.join(' OR ')} GROUP BY ${idColumn} HAVING COUNT(DISTINCT attrKey) = ${filters.length}`,
    params,
  };
}
