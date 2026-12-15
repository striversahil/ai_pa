// match-guide.ts — which guide rows are asked / scored for one product.
//
// Split out of match.ts (2026-12-15) when nested specs + conditional gates
// pushed it past the 400-line budget. Pure and framework-free; match.ts
// re-exports these so existing importers keep one surface.
//
// Conditional field rules mean "required" is no longer a static list: a spec can
// become required once another spec's answer matches. Nothing here touches
// pricing — inactive fields are simply not asked and not scored.
import { fieldState, parseConditions, requiredKeys, type SpecCondition } from './spec-conditions';
import type { MatchGuideRow } from './match';

/** Active required checklist for one product, sortOrder ascending. */
export function requiredChecklist(guide: MatchGuideRow[] | undefined): MatchGuideRow[] {
  return ((guide ?? []) as MatchGuideRow[])
    .filter((g) => g && g.active && g.isRequired)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

/** Contract view of a full active guide (props + rules + required list). */
function guideContract(guide: MatchGuideRow[]) {
  const props: Record<string, unknown> = {};
  const conditions: SpecCondition[] = [];
  for (const g of guide) {
    props[g.attrKey] = {};
    conditions.push(...parseConditions(g.condition, g.attrKey));
  }
  return { props, conditions, required: guide.filter((g) => g.isRequired).map((g) => g.attrKey) };
}

/**
 * What the chat should ask RIGHT NOW: everything active whose state is
 * required, plus anything a rule just made required (and minus anything a rule
 * made inactive). Order follows the guide's sortOrder.
 */
export function askableChecklist(
  guide: MatchGuideRow[] | undefined,
  specs: Record<string, unknown> = {},
): MatchGuideRow[] {
  const rows = ((guide ?? []) as MatchGuideRow[])
    .filter((g) => g && g.active)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  if (!rows.length) return [];
  const byKey = new Map(rows.map((r) => [r.attrKey, r]));
  return requiredKeys(guideContract(rows), specs)
    .map((k) => byKey.get(k))
    .filter(Boolean) as MatchGuideRow[];
}

/** An inactive field is not something to score the vendor against. */
export function conditionApplicable(g: MatchGuideRow, specs: Record<string, string>): boolean {
  return fieldState(parseConditions(g.condition, g.attrKey), g.attrKey, specs, g.isRequired).active;
}