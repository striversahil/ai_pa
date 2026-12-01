// pure.ts — framework-free stock math + variant identity (mirror: frontend/src/stock/format.ts).
// sync-only: never import io/service here.
import type { MovementKind, StockStatus } from './types';

const isBlank = (v: unknown): boolean =>
  v === null || v === undefined || (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0);

/**
 * Canonical digest of a variant's specs: sorted keys, JSON-encoded. Two stock
 * items of the same product are the same variant iff this string matches.
 */
export function canonicalSpecKey(specs: Record<string, unknown>): string {
  const entries = Object.entries(specs ?? {})
    .filter(([, v]) => !isBlank(v))
    .map(([k, v]) => [k, Array.isArray(v) ? v.map(String) : v] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify(Object.fromEntries(entries));
}

/** Human digest shown in tables, e.g. `Grade XXX · Width (cm) 110`. */
export function specLabelFor(
  props: Record<string, { label?: string }> | null | undefined,
  specs: Record<string, unknown>,
  maxLen = 140,
): string {
  if (!specs || !Object.keys(specs).length) return '';
  const order = props ? Object.keys(props) : [];
  const keys = [...order.filter((k) => k in specs), ...Object.keys(specs).filter((k) => !order.includes(k))];
  const parts: string[] = [];
  for (const key of keys) {
    const v = specs[key];
    if (isBlank(v)) continue;
    const prop = props?.[key];
    const text = Array.isArray(v) ? v.map(String).join(', ') : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
    const label = String(prop?.label ?? key).replace(/\s*\(.*?\)\s*/g, ' ').trim();
    parts.push(`${label} ${text}`);
  }
  const out = parts.join(' · ');
  return out.length > maxLen ? `${out.slice(0, maxLen - 1)}…` : out;
}

/** +1 = stock in, −1 = stock out, 0 = two-legged (transfer). */
export function movementSign(kind: MovementKind): 1 | -1 | 0 {
  if (kind === 'purchase-in' || kind === 'opening' || kind === 'return-in') return 1;
  if (kind === 'sales-out' || kind === 'scrap-out') return -1;
  return 0;
}

/** Weighted-average cost after receiving `qty` at `rate` (issues never change it). */
export function nextAvgCost(onHand: number, avgCost: number, qty: number, rate: number): number {
  if (!(qty > 0) || !(rate > 0)) return avgCost;
  const base = Math.max(0, onHand);
  const total = base + qty;
  if (!(total > 0)) return rate;
  const next = (base * Math.max(0, avgCost) + qty * rate) / total;
  return Math.round(next * 1e6) / 1e6;
}

export function stockStatus(available: number, reorderLevel: number): StockStatus {
  if (available <= 0) return 'out';
  if (available <= reorderLevel) return 'low';
  return 'ok';
}

/** Days since the last approved movement; 9999 when the variant never moved. */
export function deadDays(lastMoveDay: string, today: string): number {
  if (!lastMoveDay) return 9999;
  const a = Date.parse(`${lastMoveDay}T00:00:00Z`);
  const b = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.max(0, Math.floor((b - a) / 86400000));
}

/** ABC classes by cumulative stock value (Pareto: A ≤80%, B ≤95%, rest C). */
export function abcClass(cumulativeShare: number): 'A' | 'B' | 'C' {
  if (cumulativeShare <= 0.8) return 'A';
  if (cumulativeShare <= 0.95) return 'B';
  return 'C';
}

/** Round a qty up to a MOQ multiple (min one MOQ when qty > 0). */
export function roundUpToMoq(qty: number, moq: number): number {
  const m = Number(moq) || 0;
  if (m <= 0) return Math.max(0, Math.ceil(qty));
  if (qty <= 0) return 0;
  return Math.ceil(qty / m) * m;
}

/** Fill-to-max suggestion, MOQ-rounded — never stored, never a movement. */
export function pendingToOrder(available: number, maxLevel: number, reorderLevel: number, moq: number): number {
  const target = maxLevel > 0 ? maxLevel : reorderLevel * 2;
  if (target <= 0 || available >= target) return 0;
  return roundUpToMoq(target - available, moq);
}
