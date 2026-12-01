// spec-expr.ts — the ONE frontend spelling of a `?spec=` filter.
// mirror: founder-os_backend/src/shared/spec-filter.ts (parse/format only;
// the backend still owns the SQL). Examples: brand:PIX · width_mm:>=1000 ·
// material:in:ss,gi · thickness_mm:0.5..2.
export type SpecOp = 'eq' | 'gte' | 'lte' | 'in' | 'range';

export interface SpecFilter { key: string; op: SpecOp; value: string }

const num = (s: string): boolean => s.trim() !== '' && Number.isFinite(Number(s));

export function parseSpecExpr(raw: string): SpecFilter | null {
  const s = String(raw ?? '').trim();
  const i = s.indexOf(':');
  if (i <= 0) return null;
  const key = s.slice(0, i).trim();
  const rest = s.slice(i + 1).trim();
  if (!key || !rest) return null;
  if (rest.startsWith('>=')) return { key, op: 'gte', value: rest.slice(2).trim() };
  if (rest.startsWith('<=')) return { key, op: 'lte', value: rest.slice(2).trim() };
  if (rest.startsWith('in:')) return { key, op: 'in', value: rest.slice(3).trim() };
  if (rest.includes('..')) {
    const [a, b] = rest.split('..');
    if (!num(a) || !num(b)) return null;
    return { key, op: 'range', value: `${a.trim()}..${b.trim()}` };
  }
  return { key, op: 'eq', value: rest };
}

export function specToExpr(f: SpecFilter): string {
  if (f.op === 'gte') return `${f.key}:>=${f.value}`;
  if (f.op === 'lte') return `${f.key}:<=${f.value}`;
  if (f.op === 'in') return `${f.key}:in:${f.value}`;
  if (f.op === 'range') return `${f.key}:${f.value}`;
  return `${f.key}:${f.value}`;
}

export const SPEC_OPS: { value: SpecOp; label: string; hint: string }[] = [
  { value: 'eq', label: 'is', hint: 'PIX' },
  { value: 'gte', label: 'at least', hint: '1000' },
  { value: 'lte', label: 'at most', hint: '2000' },
  { value: 'range', label: 'between', hint: '0.5..2' },
  { value: 'in', label: 'any of', hint: 'ss,gi' },
];
