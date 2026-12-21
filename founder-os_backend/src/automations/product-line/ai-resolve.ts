// ai-resolve.ts — ONE shared AI-first catalogue resolver.
//
// Exact canonical identity (stored/user-picked productId or exact product
// name/key) is a free shortcut; everything else goes to ONE batched model call
// that returns an exact active productId directly from the live catalogue.
// The answer is validated against the live catalogue and confidence-gated
// (0.65); below the gate stays unmatched (with validated alternatives exposed
// only for a manual picker). There is NO heuristic alias/substring/token
// fallback anywhere — a miss stays a miss.
//
// Optimisations:
//   - unresolved inputs are batched into ONE model call;
//   - per-input resolutions are KV-cached keyed by the catalogue revision
//     (`catalogue-resolve`), bumped by every Product Line write via
//     `invalidateLiveCatalog`; the old v1 cache prefix is never read;
//   - the configured AI chain is tried in order (fastest configured leg first,
//     failover on error), JSON mode, temperature 0, reasoning off;
//   - resolution stats are logged for every call.
import { cacheGet, cacheRev, cacheSet } from '../../shared/cache';
import { getGateway } from '../../shared/ai-gateway';
import { resolveAiChain } from '../../shared/intake-chain';
import { getLiveCatalog } from './catalog-live';
import {
  RESOLVE_CACHE_PREFIX,
  RESOLVE_CONFIDENCE_MIN,
  RESOLVE_MISS_TTL_MS,
  RESOLVE_REV_NAME,
  RESOLVE_SYSTEM_PROMPT,
  RESOLVE_TTL_MS,
  buildCataloguePrompt,
  buildResolveUserContent,
  exactCatalogueProduct,
  parseResolveResponse,
  resolveInputKey,
  toResolveHit,
  type CatalogueProduct,
  type ResolveInput,
  type ResolveResult,
} from './ai-resolve-pure';

export { RESOLVE_CONFIDENCE_MIN, RESOLVE_TTL_MS } from './ai-resolve-pure';
export type { CatalogueProduct, ResolveHit, ResolveInput, ResolveResult } from './ai-resolve-pure';

const AI_TIMEOUT_MS = 45_000;
const AI_TOTAL_TIMEOUT_MS = 90_000;
const AI_TTFT_MS = 20_000;

export interface ResolveOptions {
  /** Force one provider leg (bulk backfills — skips the rest of the chain). */
  forceProvider?: string;
  timeoutMs?: number;
}

interface CachedResolve {
  productId: string | null;
  confidence: number;
  suggestionIds: string[];
}

const emptyResult = (): ResolveResult => ({ product: null, confidence: 0, source: null, suggestions: [] });

async function loadResolveCatalogue(): Promise<CatalogueProduct[]> {
  const live = await getLiveCatalog().catch(() => null);
  return ((live as any)?.products ?? [])
    .filter((p: any) => p && p.active !== false && p.id)
    .map((p: any) => ({
      id: String(p.id),
      key: String(p.key ?? ''),
      name: String(p.label ?? p.name ?? ''),
      category: String(p.category ?? ''),
      aliases: Array.isArray(p.aliases) ? p.aliases.map(String).filter(Boolean) : [],
      active: true,
    }));
}

function fromCache(cached: CachedResolve | null, byId: Map<string, CatalogueProduct>): ResolveResult | null {
  if (!cached) return null;
  if (cached.productId && !byId.has(String(cached.productId))) return null;
  const product = cached.productId ? toResolveHit(byId.get(String(cached.productId))!) : null;
  const suggestions = (Array.isArray(cached.suggestionIds) ? cached.suggestionIds : [])
    .map((id) => byId.get(String(id)))
    .filter(Boolean)
    .map((p) => toResolveHit(p as CatalogueProduct));
  return {
    product,
    confidence: Number(cached.confidence) || 0,
    source: product ? 'ai' : null,
    suggestions,
  };
}

function toCache(r: ResolveResult): CachedResolve {
  return {
    productId: r.product?.id ?? null,
    confidence: r.confidence,
    suggestionIds: r.suggestions.map((s) => s.id),
  };
}

/**
 * Resolve one or many catalogue inputs. Never throws: unavailable AI, a
 * failed call or a malformed answer all resolve to `{ product: null }`.
 */
export async function resolveCatalogue(
  env: Record<string, unknown> | null | undefined,
  inputs: ResolveInput[],
  opts: ResolveOptions = {},
): Promise<ResolveResult[]> {
  const list = Array.isArray(inputs) ? inputs : [];
  const started = Date.now();
  if (list.length === 0) return [];
  const products = await loadResolveCatalogue();
  if (products.length === 0) return list.map(() => emptyResult());
  const byId = new Map(products.map((p) => [p.id, p]));
  const results: (ResolveResult | null)[] = list.map(() => null);
  const pendingIdx: number[] = [];
  let nExact = 0;
  let nCache = 0;
  let nAi = 0;
  let nInferred = 0;
  let nMiss = 0;
  let providerUsed = '';

  list.forEach((input, i) => {
    const hit = exactCatalogueProduct(products, input);
    if (hit) {
      results[i] = { product: toResolveHit(hit), confidence: 1, source: 'exact', suggestions: [] };
      nExact += 1;
    } else {
      pendingIdx.push(i);
    }
  });

  let rev = '';
  if (pendingIdx.length > 0) {
    rev = await cacheRev(RESOLVE_REV_NAME).catch(() => '0');
    const stillPending: number[] = [];
    for (const i of pendingIdx) {
      const key = `${RESOLVE_CACHE_PREFIX}${rev}:${resolveInputKey(list[i])}`;
      const hit = fromCache(await cacheGet<CachedResolve>(key, RESOLVE_TTL_MS).catch(() => null), byId);
      if (hit) {
        results[i] = hit;
        nCache += 1;
      } else {
        stillPending.push(i);
      }
    }
    pendingIdx.length = 0;
    pendingIdx.push(...stillPending);
  }

  if (pendingIdx.length > 0 && env) {
    const chain = await resolveAiChain(env as any, opts.forceProvider).catch(() => []);
    if (chain.length > 0) {
      const gateway = getGateway(env as any);
      const system = `${RESOLVE_SYSTEM_PROMPT}\n\nCatalogue:\n${buildCataloguePrompt(products)}`;
      const user = `Resolve each line:\n${buildResolveUserContent(pendingIdx.map((i) => list[i]))}`;
      let parsed: ResolveResult[] | null = null;
      for (const leg of chain) {
        try {
          const raw = await gateway.completeJsonStream<any>({
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
            temperature: 0,
            json: true,
            provider: leg.provider,
            ...(leg.model ? { model: leg.model } : {}),
            timeoutMs: opts.timeoutMs ?? AI_TIMEOUT_MS,
            ttftMs: AI_TTFT_MS,
            totalTimeoutMs: AI_TOTAL_TIMEOUT_MS,
            maxAttempts: 2,
            reasoningOff: true,
          });
          parsed = parseResolveResponse(raw, products, pendingIdx.length);
          if (parsed) {
            providerUsed = leg.provider;
            break;
          }
          console.log(`[catalogue-resolve] provider=${leg.provider} returned malformed JSON — trying next`);
        } catch (e: any) {
          console.log(`[catalogue-resolve] provider=${leg.provider} failed (${String(e?.message ?? e).slice(0, 120)})`);
        }
      }
      if (parsed) {
        const writes: Promise<void>[] = [];
        pendingIdx.forEach((inputIdx, k) => {
          const r = parsed![k] ?? emptyResult();
          results[inputIdx] = r;
          if (r.product) nAi += 1;
          else {
            nMiss += 1;
            if (r.suggestions.length > 0) nInferred += 1;
          }
          const key = `${RESOLVE_CACHE_PREFIX}${rev}:${resolveInputKey(list[inputIdx])}`;
          writes.push(cacheSet(key, toCache(r), r.product ? RESOLVE_TTL_MS : RESOLVE_MISS_TTL_MS).catch(() => {}));
        });
        await Promise.all(writes);
      } else {
        nMiss += pendingIdx.length;
      }
    } else {
      nMiss += pendingIdx.length;
    }
  } else {
    nMiss += pendingIdx.length;
  }

  const out = results.map((r) => r ?? emptyResult());
  console.log(
    `[catalogue-resolve] n=${list.length} exact=${nExact} cache=${nCache} ai=${nAi} inferred=${nInferred} miss=${nMiss}${providerUsed ? ` provider=${providerUsed}` : ''} ms=${Date.now() - started}`,
  );
  return out;
}

export async function resolveCatalogueOne(
  env: Record<string, unknown> | null | undefined,
  input: ResolveInput,
  opts: ResolveOptions = {},
): Promise<ResolveResult> {
  const [r] = await resolveCatalogue(env, [input], opts);
  return r ?? emptyResult();
}
