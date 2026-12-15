// modules/ops/matching.ts — precedence and first-match-wins (§6.3).
//
// PURE and sync-only (no io import) so the same ordering the dispatcher runs is
// the one the console previews and the guards pin. Split out of rules.ts, whose
// persistence half imports the notifier.
import { describeCondition, evaluateCondition, type Condition, type EvalRow } from './conditions';

/** The slice of a rule that matching needs (structural, so the store can pass its own). */
export interface MatchableRule {
  id: string;
  name: string;
  enabled: boolean;
  continueMatch: boolean;
  condition: Condition;
  actions: { kind: string }[];
}

/**
 * Ordered first-match-wins. Rules arrive pre-sorted by priority, so the engine
 * never has to guess an order; `continueMatch` lets a rule compose with the next
 * one instead of stopping evaluation.
 */
export function matchRules<T extends MatchableRule>(rules: T[], row: EvalRow): T[] {
  const out: T[] = [];
  for (const r of rules) {
    if (!r.enabled) continue;
    if (!evaluateCondition(r.condition, row)) continue;
    out.push(r);
    if (!r.continueMatch) break;
  }
  return out;
}

/** The "why did this match" trace the console shows (§6.3). */
export function matchTrace(matched: MatchableRule[], row: EvalRow): string {
  if (!matched.length) return 'no rule matched — queued as unclassified';
  return matched
    .map((r) => `${r.name || r.id} [${describeCondition(r.condition)}] → ${r.actions.map((a) => a.kind).join('+')}`)
    .join(' ⇒ ');
}