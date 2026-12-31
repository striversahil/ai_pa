// src/lms/format.ts — shared LMS accent palette + small display helpers.
export const ACCENTS: Record<string, { from: string; to: string; soft: string; text: string }> = {
  indigo: { from: '#6366f1', to: '#8b5cf6', soft: 'rgba(99,102,241,.14)', text: '#818cf8' },
  violet: { from: '#8b5cf6', to: '#d946ef', soft: 'rgba(139,92,246,.14)', text: '#a78bfa' },
  emerald: { from: '#10b981', to: '#14b8a6', soft: 'rgba(16,185,129,.14)', text: '#34d399' },
  amber: { from: '#f59e0b', to: '#f97316', soft: 'rgba(245,158,11,.14)', text: '#fbbf24' },
  rose: { from: '#f43f5e', to: '#ec4899', soft: 'rgba(244,63,94,.14)', text: '#fb7185' },
  sky: { from: '#0ea5e9', to: '#6366f1', soft: 'rgba(14,165,233,.14)', text: '#38bdf8' },
};
export function accentOf(name?: string) {
  return ACCENTS[String(name || 'indigo')] ?? ACCENTS.indigo;
}
export function pct(done: number, total: number): number {
  return total > 0 ? Math.round((Math.max(0, Math.min(total, done)) / total) * 100) : 0;
}
export function fmtMinutes(n: number): string {
  if (!n) return '';
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
export function statusLabel(s: string): string {
  return s === 'completed' ? 'Completed' : s === 'in_progress' ? 'In progress' : 'Not started';
}
