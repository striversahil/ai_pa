// spec-check-pure.ts — pure helpers for the shared AI required-spec check.
//
// Used by vision intake, historical reclassification and the sales
// "AI inferred product" selection flow. No I/O: prompt input construction,
// verdict normalisation (valid AI verdict = Array.isArray(c.missing)) and the
// item-level verification remark.
import type { RequiredSpecQuestion } from './ai-spec-flags';
import type { LiveProduct } from '../../automations/product-line/catalog-live';
import { EXTRA_SPEC_KEYS, validateSpecsFor, type SpecValue } from '../../automations/product-line/kyp-schema';

export interface SpecCheckEntry {
  item: any;
  questions: RequiredSpecQuestion[];
  product?: LiveProduct;
}

export interface SpecCheckResult {
  /** null = AI verdict invalid/unavailable (never creates flags). */
  missing: RequiredSpecQuestion[] | null;
  kypMissing: string[];
  kypComplete: boolean;
  specValues?: Record<string, SpecValue>;
}

/** Conditional fallbacks like "If the client is unsure of the grade, request
 *  a picture..." are not hard requirements when the primary spec is given. */
export function keepRequiredQuestion(a: RequiredSpecQuestion): boolean {
  const low = String(a?.question ?? '').toLowerCase();
  if (low.includes('if the client is unsure of the grade')) return false;
  if (low.includes('request a picture or a physical swatch')) return false;
  if (low.startsWith('if the client is unsure') && low.includes('request a picture')) return false;
  return true;
}

/** Item text fed to the spec checker: client wording + split fields + any
 *  remark/note carried on the item. */
export function specTextForItem(item: any): string {
  return [
    item?.name,
    item?.spec,
    item?.qty,
    item?.verbatim ? `Original wording: ${item.verbatim}` : '',
    item?.remark,
    item?.remarks,
    item?.note,
    item?.notes,
    item?.expectedNote,
  ]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .join(' | ')
    .slice(0, 4000);
}

export function buildSpecCheckInput(entries: SpecCheckEntry[]): string {
  return (Array.isArray(entries) ? entries : [])
    .map(({ item, questions, product }, k) => {
      const checklist = (questions ?? []).map((a, ai) => `${ai}. ${a.question}`).join('\n');
      const fields = Object.fromEntries(Object.entries(product?.props ?? {}).map(([key, p]) => [key, [p.label, p.type, p.enum]]));
      for (const key of EXTRA_SPEC_KEYS) fields[key] ??= [key, 'string'];
      return `Item ${k} spec: ${JSON.stringify(specTextForItem(item))}\nChecklist:\n${checklist}\nFields: ${JSON.stringify(fields)}`;
    })
    .join('\n\n---\n\n');
}

export function computeSpecCheckResults(checks: any, entries: SpecCheckEntry[]): SpecCheckResult[] {
  const list = Array.isArray(entries) ? entries : [];
  const rows = Array.isArray(checks) ? checks : [];
  return list.map(({ item, questions, product }, k) => {
    const qs = Array.isArray(questions) ? questions : [];
    const allMissing = (): SpecCheckResult => ({
      missing: null,
      kypMissing: qs.map((q) => q.question),
      kypComplete: false,
    });
    const c = rows[k];
    if (!c || !Array.isArray(c.missing) || (c.index !== undefined && c.index !== k)) return allMissing();
    const idxs: number[] = c.missing
      .map((n: any) => Number(n))
      .filter((n: number) => Number.isFinite(n) && n >= 0 && n < qs.length);
    let missing = idxs.map((n) => qs[n]).filter(Boolean) as RequiredSpecQuestion[];
    // Deterministic micron/flour alternative fix (same as intake): the single
    // checklist entry covers "micron opening if known, else flour type".
    const hay = specTextForItem(item).toLowerCase();
    missing = missing.filter((m) => {
      const low = m.question.toLowerCase();
      if (low.includes('micron opening') && low.includes('flour it is sifting')) {
        if (hay.includes('micron') || hay.includes('maida') || hay.includes('suji') || hay.includes('rava') || hay.includes('bran') || hay.includes('chokar')) return false;
      }
      return true;
    });
    // A missing-only verdict can still drive existing flags, but never
    // authorizes a purchase match. Do not silently drop unsupported details.
    let specValues: SpecCheckResult['specValues'];
    if (product && rows.length === list.length && c.index === k && c.values && typeof c.values === 'object'
        && !Array.isArray(c.values) && typeof c.unmapped === 'boolean') {
      const check = validateSpecsFor(product, c.values);
      // Empty snapshot = checked, no safe variant. Never retry ambiguous text
      // until the underlying spec changes.
      specValues = !c.unmapped && !c.missing.length && check.ok && !check.missing.length
        && Object.keys(check.specs).length === Object.keys(c.values).length ? check.specs : {};
    }
    return {
      specValues,
      missing,
      kypMissing: missing.map((m) => m.question),
      kypComplete: missing.length === 0,
    };
  });
}

export function specCheckRemark(
  result: { missing: SpecCheckResult['missing']; kypMissing: string[]; kypComplete?: boolean },
  questionCount: number,
): string {
  if (questionCount === 0) return 'AI spec check: no required specs for this product';
  if (result.missing === null) return 'AI spec check unavailable — verify specs manually';
  const complete = result.kypComplete ?? result.kypMissing.length === 0;
  if (complete) return 'AI spec check: all required specs complete';
  return `AI spec check: missing ${result.kypMissing.length} — ${result.kypMissing.join(', ')}`.slice(0, 500);
}
