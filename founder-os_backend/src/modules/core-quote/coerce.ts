// core-quote/coerce.ts — the four coercions every template field passes
// through. Split out of template.ts so the column normalizer (
// template-columns.ts) can share them without an import cycle.

export const txt = (v: unknown, max: number): string => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
export const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
export const clamp = (v: unknown, min: number, max: number, fallback: number): number => {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Math.round(num(v) * 100) / 100;
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : fallback));
};
export const color = (v: unknown, fallback: string): string =>
  /^#[0-9a-f]{6}$/i.test(String(v ?? '')) ? String(v).toUpperCase() : fallback;