// catalogue-ai-resolve.test.mjs — Guard: AI-first catalogue resolution only.
//
// Founder decision 2026-12-21: heuristic/manual product matching is removed
// entirely (it misclassified "belt fastner" → Pipe Tee because the alias "T"
// matched any letter t). The ONE shared resolver resolves exact canonical
// identity (productId/key or exact product name; never aliases) as a free
// shortcut, otherwise ONE batched model call returns a validated ACTIVE
// productId from the live catalogue with a 0.65 confidence gate. Aliases are
// prompt hints only; no code-based alias/substring/token/grade matching and no
// name/category resolve-back may be reintroduced.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/catalogue-ai-resolve.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const pureMod = await import(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'ai-resolve-pure.ts')));
const intakePure = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'vision-intake-parts', 'pure.ts')));
const {
  RESOLVE_CONFIDENCE_MIN, exactCatalogueProduct, parseResolveResponse,
  buildCataloguePrompt, buildResolveUserContent, resolveInputKey,
} = pureMod;

const SRC = join(BACKEND_DIR, 'src');
const PRODUCTS = [
  { id: 'pi_belt_fastener', key: 'belt_fastener', name: 'Belt Fastener', category: 'conveying_accessories', aliases: ['conveyor belt joint', 'belt patti'], active: true },
  { id: 'pi_pipe_tee', key: 'pipe_tee', name: 'Pipe Tee', category: 'pipe_and_duct_accessories', aliases: ['T-junction', 'branch tee'], active: true },
  { id: 'pi_milling_fabric', key: 'milling_fabric', name: 'Milling Fabric', category: 'plansifter_accessories', aliases: ['GG', 'XXX', 'Sefar Nytal'], active: true },
  { id: 'pi_retired', key: 'retired', name: 'Retired Product', category: 'miscellaneous_mill_spares', aliases: [], active: false },
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}
const readSrc = (rel) => readFileSync(join(SRC, ...rel), 'utf8');

describe('exact identity shortcut — canonical only, never alias equality', () => {
  it('accepts a stored productId (id or key) and active rows only', () => {
    assert.equal(exactCatalogueProduct(PRODUCTS, { productId: 'pi_belt_fastener' })?.id, 'pi_belt_fastener');
    assert.equal(exactCatalogueProduct(PRODUCTS, { productId: 'belt_fastener' })?.id, 'pi_belt_fastener');
    assert.equal(exactCatalogueProduct(PRODUCTS, { productId: 'pi_retired' }), null, 'inactive rows never resolve');
  });

  it('accepts an exact canonical product name / key, not fuzzy wording', () => {
    assert.equal(exactCatalogueProduct(PRODUCTS, { name: 'Belt Fastener' })?.id, 'pi_belt_fastener');
    assert.equal(exactCatalogueProduct(PRODUCTS, { name: '  belt fastener ' })?.id, 'pi_belt_fastener');
    assert.equal(exactCatalogueProduct(PRODUCTS, { name: 'belt fastner' }), null, 'typo must go to AI, not match');
    assert.equal(exactCatalogueProduct(PRODUCTS, { name: 'Belt' }), null, 'partial name must go to AI');
  });

  it('exact alias equality does NOT bypass AI', () => {
    assert.equal(exactCatalogueProduct(PRODUCTS, { name: 'conveyor belt joint' }), null);
    assert.equal(exactCatalogueProduct(PRODUCTS, { name: 'T' }), null);
    assert.equal(exactCatalogueProduct(PRODUCTS, { productId: 'conveyor belt joint' }), null);
  });
});

describe('AI response validation — active productId only, 0.65 gate, no resolve-back', () => {
  it('accepts a valid active productId at/above the gate', () => {
    const out = parseResolveResponse(
      { matches: [{ index: 0, productId: 'pi_belt_fastener', confidence: 0.86, alternatives: ['pi_pipe_tee'] }] },
      PRODUCTS,
      1,
    );
    assert.equal(out[0].product.id, 'pi_belt_fastener');
    assert.equal(out[0].source, 'ai');
    assert.equal(out[0].confidence, 0.86);
    assert.deepEqual(out[0].suggestions.map((s) => s.id), ['pi_pipe_tee']);
    assert.equal(RESOLVE_CONFIDENCE_MIN, 0.65);
  });

  it('rejects unknown ids, names, aliases and inactive ids — no resolve-back', () => {
    for (const bad of ['Belt Fastener', 'conveyor belt joint', 'pi_made_up', 'pi_retired', '', null]) {
      const out = parseResolveResponse(
        { matches: [{ index: 0, productId: bad, confidence: 0.99 }] },
        PRODUCTS,
        1,
      );
      assert.equal(out[0].product, null, `${String(bad)} must not resolve`);
    }
  });

  it('below the confidence gate stays unmatched but exposes validated suggestions only', () => {
    const out = parseResolveResponse(
      { matches: [{ index: 0, productId: 'pi_pipe_tee', confidence: 0.4, alternatives: ['pi_belt_fastener', 'not_a_product', 'pi_retired'] }] },
      PRODUCTS,
      1,
    );
    assert.equal(out[0].product, null);
    assert.equal(out[0].source, null);
    assert.deepEqual(out[0].suggestions.map((s) => s.id), ['pi_pipe_tee', 'pi_belt_fastener']);
  });

  it('pairs batched entries by index and returns one result per input', () => {
    const out = parseResolveResponse(
      { matches: [
        { index: 1, productId: 'pi_milling_fabric', confidence: 0.9 },
        { index: 0, productId: 'pi_belt_fastener', confidence: 0.8 },
      ] },
      PRODUCTS,
      2,
    );
    assert.deepEqual(out.map((r) => r.product?.id), ['pi_belt_fastener', 'pi_milling_fabric']);
  });

  it('malformed answers return null instead of guessing', () => {
    assert.equal(parseResolveResponse(null, PRODUCTS, 1), null);
    assert.equal(parseResolveResponse({ nope: true }, PRODUCTS, 1), null);
    const partial = parseResolveResponse({ matches: [] }, PRODUCTS, 2);
    assert.deepEqual(partial.map((r) => r.product), [null, null]);
  });
});

describe('prompt + batching helpers', () => {
  it('lists every active catalogue id/name/category and aliases as hints only', () => {
    const prompt = buildCataloguePrompt(PRODUCTS);
    assert.ok(prompt.includes('pi_belt_fastener | conveying_accessories | Belt Fastener | aliases: conveyor belt joint, belt patti'));
    assert.ok(prompt.includes('pi_milling_fabric') && prompt.includes('GG, XXX, Sefar Nytal'));
    assert.ok(!prompt.includes('pi_retired'), 'inactive rows stay out of the prompt');
  });

  it('batches every unresolved line into one numbered user block', () => {
    const text = buildResolveUserContent([
      { name: 'belt fastner', spec: '8 mm', qty: '2 box', verbatim: 'belt fastner 8 mm 2 box' },
      { name: '24 GG 115 cm' },
    ]);
    assert.equal(text.split('\n').length, 2);
    assert.ok(text.startsWith('0. belt fastner | 8 mm | 2 box | belt fastner 8 mm 2 box'));
    assert.ok(text.includes('1. 24 GG 115 cm'));
  });

  it('cache key is stable for identical inputs and distinct for different ones', () => {
    const a = resolveInputKey({ name: 'belt fastner', spec: '8 mm' });
    assert.equal(a, resolveInputKey({ name: 'belt fastner', spec: '8 mm' }));
    assert.notEqual(a, resolveInputKey({ name: 'belt fastener', spec: '8 mm' }));
  });
});

describe('heuristic product matching cannot be reintroduced', () => {
  it('no matcher functions/exports remain anywhere in backend src', () => {
    const banned = /\b(matchCatalogueProducts|rankProducts|matchCatalogue|tokenOverlap|matchStoredToLines|lookupDeterministic|lookupToken|LOOKUP_FALLBACK_SYSTEM|buildLookupList|matchGradeRule|INTAKE_GRADE_RULES)\b/;
    const hits = walk(SRC)
      .filter((f) => !/debtors-tracker/.test(f))
      .filter((f) => banned.test(readFileSync(f, 'utf8')));
    assert.deepEqual(hits, [], `heuristic matcher reintroduced in: ${hits.join(', ')}`);
  });

  it('intake has no name-based pairing and resolves stored rows through the shared AI resolver', () => {
    const io = readSrc(['modules', 'enquiries', 'vision-intake-parts', 'io.ts']);
    const pure = readSrc(['modules', 'enquiries', 'vision-intake-parts', 'pure.ts']);
    assert.ok(io.includes('resolveCatalogue(env'), 'intake must use the shared AI resolver');
    assert.ok(io.includes('lineId') && io.includes('itemSnapshot'), 'stable line pairing + snapshot guard');
    assert.ok(!io.includes('matchStoredToLines') && !io.includes('matchGradeRule'), 'no name/grade matcher in intake');
    assert.ok(!pure.includes('lookupDeterministic') && !pure.includes('lookupToken') && !pure.includes('buildLookupList'), 'no deterministic tiers in intake pure');
    assert.ok(intakePure.itemSnapshot({ name: 'a' }) !== intakePure.itemSnapshot({ name: 'b' }), 'snapshot changes with edits');
  });

  it('imports / quote prefill / chat use exact identity or the shared resolver only', () => {
    const rateImport = readSrc(['automations', 'product-line', 'rate-import.ts']);
    const selling = readSrc(['automations', 'product-line', 'selling-rates.ts']);
    const quote = readSrc(['modules', 'core-quote', 'service.ts']);
    const chat = readSrc(['modules', 'enquiries', 'chat-tools-pricing.ts']);
    assert.ok(!/aliases\.some/.test(rateImport), 'rate import must not alias-match');
    assert.ok(!/aliases\.some/.test(selling), 'selling import must not alias-match');
    assert.ok(!/includes\(q\)|q\.includes|label\.toLowerCase\(\)\.includes/.test(selling), 'selling import must not loose-contains');
    assert.ok(!quote.includes('matchCatalogueProducts'), 'quote prefill must not use heuristic matcher');
    assert.ok(quote.includes('resolveSellingPrice') && quote.includes('productId'), 'quote prefill uses stored productId/exact name');
    assert.ok(chat.includes('resolveCatalogue'), 'chat uses the shared AI resolver');
    assert.ok(!chat.includes('rankProducts') && !chat.includes('resolveProduct('), 'chat has no heuristic matcher');
  });

  it('match.ts keeps pricing/scoring only', () => {
    const match = readSrc(['automations', 'product-line', 'match.ts']);
    assert.ok(match.includes('scoreRates') && match.includes('salesSafeQuote'), 'pricing helpers stay');
    assert.ok(!match.includes('matchCatalogueProducts') && !match.includes('rankProducts') && !match.includes('matchTokens'), 'matcher stripped');
  });

  it('historical reclassification uses the shared resolver and keeps dry-run default', () => {
    const rec = readSrc(['modules', 'enquiries', 'reclassify.ts']);
    const runner = readSrc(['worker', 'routes', 'runner.ts']);
    assert.ok(rec.includes('resolveCatalogue(env'), 'reclassify must use the shared AI resolver');
    assert.ok(rec.includes("opts?.apply === true"), 'dry-run unless apply is explicitly true');
    assert.ok(!/matchCatalogueProducts|rankProducts|lookupDeterministic/.test(rec), 'no heuristic matcher in reclassify');
    assert.ok(runner.includes('/api/runner/enquiries/reclassify') && runner.includes('requireSecret'), 'runner endpoint is secret-gated');
  });
});
