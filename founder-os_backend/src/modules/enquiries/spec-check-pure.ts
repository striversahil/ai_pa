// spec-check-pure.ts — pure helpers for the shared AI required-spec check.
//
// Used by vision intake, historical reclassification and the sales
// "AI inferred product" selection flow. No I/O: prompt input construction,
// verdict normalisation (valid AI verdict = Array.isArray(c.missing)) and the
// item-level verification remark.
import type { RequiredSpecQuestion } from './ai-spec-flags';

export interface SpecCheckEntry {
  item: any;
  questions: RequiredSpecQuestion[];
}

export interface SpecCheckResult {
  /** null = AI verdict invalid/unavailable (never creates flags). */
  missing: RequiredSpecQuestion[] | null;
  kypMissing: string[];
  kypComplete: boolean;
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
    item?.verbatim,
    item?.name,
    item?.spec,
    item?.qty,
    item?.remark,
    item?.remarks,
    item?.note,
    item?.notes,
    item?.expectedNote,
  ]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean)
    .join(' | ')
    .slice(0, 1200);
}

export function buildSpecCheckInput(entries: SpecCheckEntry[]): string {
  return (Array.isArray(entries) ? entries : [])
    .map(({ item, questions }, k) => {
      const checklist = (questions ?? []).map((a, ai) => `${ai}. ${a.question}`).join('\n');
      return `Item ${k} spec: "${specTextForItem(item)}"\nChecklist:\n${checklist}`;
    })
    .join('\n\n---\n\n');
}

export function computeSpecCheckResults(checks: any, entries: SpecCheckEntry[]): SpecCheckResult[] {
  const list = Array.isArray(entries) ? entries : [];
  const rows = Array.isArray(checks) ? checks : [];
  return list.map(({ item, questions }, k) => {
    const qs = Array.isArray(questions) ? questions : [];
    const allMissing = (): SpecCheckResult => ({
      missing: null,
      kypMissing: qs.map((q) => q.question),
      kypComplete: false,
    });
    const c = rows[k];
    if (!c || !Array.isArray(c.missing)) return allMissing();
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
    return {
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
