// segment-pill.ts — the ONE Tailwind class set for a consumer/reseller chip.
// Shared by the Controller's client section and the Re-home section so a chip
// reads the same wherever the sales head meets it (Consumer = emerald,
// Reseller = violet, unset = amber). Server contract: segments.ts#applySegmentKind.

export type SegmentKind = 'consumer' | 'reseller' | '';

export function segPill(seg: string): string {
  if (seg === 'consumer') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  if (seg === 'reseller') return 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300';
  return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
}
