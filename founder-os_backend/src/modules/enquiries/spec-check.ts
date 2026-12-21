// spec-check.ts — shared AI required-spec check (live Product Line checklist).
//
// ONE implementation for vision intake, historical reclassification and the
// sales "AI inferred product" selection flow. The checklist comes from the
// LIVE KypGuide rows for the chosen product; only a valid AI verdict
// (`Array.isArray(c.missing)`) creates AI spec flags (see ai-spec-flags.ts).
import { getProductDetail } from '../../automations/product-line/service';
import { getGateway } from '../../shared/ai-gateway';
import { resolveAiChain } from '../../shared/intake-chain';
import { SPEC_CHECK_SYSTEM } from './vision-intake-parts/pure';
import type { RequiredSpecQuestion } from './ai-spec-flags';
import {
  buildSpecCheckInput,
  computeSpecCheckResults,
  keepRequiredQuestion,
  specCheckRemark,
  type SpecCheckEntry,
  type SpecCheckResult,
} from './spec-check-pure';

export type { SpecCheckEntry, SpecCheckResult } from './spec-check-pure';
export { keepRequiredQuestion, specCheckRemark, specTextForItem } from './spec-check-pure';

/** Live required checklist for one product (active + required, guide order). */
export async function listRequiredQuestions(
  productId: string,
  cache?: Map<string, RequiredSpecQuestion[]>,
): Promise<RequiredSpecQuestion[]> {
  const pid = String(productId ?? '').trim();
  if (!pid) return [];
  if (cache?.has(pid)) return cache.get(pid)!;
  let qs: RequiredSpecQuestion[] = [];
  try {
    const detail = await getProductDetail(pid).catch(() => null);
    qs = (((detail as any)?.guide ?? []) as any[])
      .filter((g: any) => g && g.active !== false && g.active !== 0 && (g.isRequired === true || g.isRequired === 1))
      .sort((a: any, b: any) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
      .map((g: any) => ({
        key: String(g.attrKey ?? '').trim().slice(0, 120),
        question: String(g.question ?? '').trim().slice(0, 2000),
        productId: pid,
      }))
      .filter((g: RequiredSpecQuestion) => !!g.question)
      .filter(keepRequiredQuestion);
  } catch { /* product without a guide — no checklist */ }
  cache?.set(pid, qs);
  return qs;
}

export interface RawSpecCheckOptions {
  /** Pin one provider/model leg (intake's router leg). */
  provider?: string;
  model?: string;
  timeoutMs?: number;
  totalTimeoutMs?: number;
}

/** One batched AI spec-check call. Returns the parsed response (or null on
 *  failure); never throws. */
export async function runSpecCheckRaw(
  env: Record<string, unknown>,
  checksInput: string,
  opts: RawSpecCheckOptions = {},
): Promise<any | null> {
  let chain: Array<{ provider: string; model?: string }> = [];
  if (opts.provider) {
    chain = [{ provider: opts.provider, ...(opts.model ? { model: opts.model } : {}) }];
  } else {
    chain = await resolveAiChain(env as any).catch(() => []);
  }
  if (chain.length === 0) return null;
  const gateway = getGateway(env as any);
  for (const leg of chain) {
    try {
      const raw = await gateway.completeJsonStream<any>({
        messages: [
          { role: 'system', content: SPEC_CHECK_SYSTEM },
          { role: 'user', content: checksInput },
        ],
        temperature: 0,
        json: true,
        provider: leg.provider,
        ...(leg.model ? { model: leg.model } : {}),
        timeoutMs: opts.timeoutMs ?? 60_000,
        ttftMs: 30_000,
        totalTimeoutMs: opts.totalTimeoutMs ?? 120_000,
        maxAttempts: 2,
        reasoningOff: true,
      });
      if (raw && Array.isArray(raw.checks)) return raw;
    } catch { /* try the next configured leg */ }
  }
  return null;
}

/** Evaluate spec completeness for one or more items against their live
 *  required checklists. Never throws; an invalid/unavailable verdict yields
 *  `missing: null` (no false AI flags). */
export async function evaluateSpecCheck(
  env: Record<string, unknown>,
  entries: SpecCheckEntry[],
  opts: RawSpecCheckOptions = {},
): Promise<SpecCheckResult[]> {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) return [];
  const checkable = list.filter((e) => (e.questions ?? []).length > 0);
  if (checkable.length === 0) {
    return list.map(() => ({ missing: [], kypMissing: [], kypComplete: true }));
  }
  const checksInput = buildSpecCheckInput(list);
  const raw = await runSpecCheckRaw(env, checksInput, opts);
  const results = computeSpecCheckResults(raw?.checks, list);
  return results.map((r, i) => {
    // A product with no required questions is complete without an AI verdict.
    if ((list[i].questions ?? []).length === 0) {
      return { missing: [], kypMissing: [], kypComplete: true };
    }
    return r;
  });
}

export async function evaluateItemSpec(
  env: Record<string, unknown>,
  item: any,
  questions: RequiredSpecQuestion[],
  opts: RawSpecCheckOptions = {},
): Promise<SpecCheckResult> {
  const [r] = await evaluateSpecCheck(env, [{ item, questions }], opts);
  return r ?? { missing: null, kypMissing: questions.map((q) => q.question), kypComplete: false };
}
