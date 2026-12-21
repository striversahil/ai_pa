// enquiry-known-rates.test.mjs — Guard: Product Line → loop known-rates picker.
//
// Locks the end state (text-level, zero deps):
//   backend  → GET /api/enquiries/product-rates exists, gated to privileged
//              desks (procurement scope or Management Review — never sales);
//              resolution uses the ONE shared AI-first catalogue resolver
//              (product-line/ai-resolve.ts): exact canonical identity is a
//              shortcut, otherwise one model call returns a validated active
//              productId (aliases are prompt hints only; 0.65 gate; KV-cached
//              by catalogue revision). No heuristic alias/substring/token
//              matcher and no new write endpoint — selection rides PATCH.
//   frontend → ONE shared picker (KnownRatesPicker, data via @/enquiry/api,
//              never fetch in the component) mounted ONLY on the two
//              privileged item views (ProcurementItemCard "Add this quote",
//              ManagementRatesPanel staged "Use this rate" + decide);
//              never on any sales surface; on an AI miss it shows validated
//              AI suggestions plus the full active catalogue for manual pick;
//              every selection stamps the Product Line trace note; sales
//              redaction stays intact.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR } from './_bundle.mjs';

const SRC = join(BACKEND_DIR, 'src');
const FE = join(BACKEND_DIR, '..', 'founder-os_frontend', 'src');
const read = (p) => readFileSync(join(FE, ...p), 'utf8');
const beread = (p) => readFileSync(join(SRC, ...p), 'utf8');

const mod = beread(['modules', 'enquiries', 'product-rates.ts']);
const resolver = beread(['automations', 'product-line', 'ai-resolve.ts']);
const resolverPure = beread(['automations', 'product-line', 'ai-resolve-pure.ts']);
const catalogLive = beread(['automations', 'product-line', 'catalog-live.ts']);
const routes = beread(['worker', 'routes', 'enquiries.ts']);
const api = read(['enquiry', 'api.ts']);
const picker = read(['components', 'KnownRatesPicker.tsx']);
const proc = read(['components', 'ProcurementItemCard.tsx']);
const mgmt = read(['components', 'ManagementRatesPanel.tsx']);
const salesSurf = read(['components', 'SpecificationsSection.tsx']);

describe('backend: privileged read-only lookup', () => {
  it('route registered with the privileged-desk gate', () => {
    assert.ok(routes.includes("'/api/enquiries/product-rates'") || routes.includes('"/api/enquiries/product-rates"'), 'missing product-rates route');
    assert.ok(routes.includes('canSeeProcurementRequests'), 'must gate on procurement / Management Review (never sales)');
    assert.ok(routes.includes('lookupKnownRates'), 'route must delegate to the shared module (thin handler)');
  });

  it('module uses the shared AI-first resolver and live catalogue accessors', () => {
    assert.ok(mod.includes('resolveCatalogue'), 'must delegate misses to the shared AI resolver');
    assert.ok(mod.includes('getLiveCatalog') && mod.includes('getRatesForProduct'), 'must read the cached product-line accessors');
    assert.ok(mod.includes('founder-os_frontend/src/enquiry/api.ts'), 'must carry the frontend mirror path');
    assert.ok(!mod.includes('rankProducts') && !mod.includes('resolveProduct('), 'no heuristic matcher in product-rates');
    assert.ok(mod.includes('catalogue') && mod.includes('candidates'), 'miss response must carry AI suggestions + full catalogue');
  });

  it('shared resolver is AI-first with validated active ids, cache + exact shortcut', () => {
    assert.ok(resolver.includes('completeJsonStream'), 'resolver must use the streamed JSON gateway path');
    assert.ok(!/\bcompleteJson\(/.test(resolver), 'resolver must not call buffered completeJson');
    assert.ok(resolver.includes('resolveAiChain'), 'must reuse the single AI gateway chain');
    assert.ok(resolver.includes('getLiveCatalog'), 'catalogue must come from the live Product Line table');
    assert.ok(resolver.includes('exactCatalogueProduct') && resolver.includes('parseResolveResponse'), 'exact identity + validated response parsing');
    assert.ok(resolverPure.includes('RESOLVE_CONFIDENCE_MIN = 0.65'), '0.65 confidence gate must be present');
    assert.ok(resolver.includes('RESOLVE_CONFIDENCE_MIN'), 'confidence gate wired in resolver');
    assert.ok(resolver.includes('cacheRev') && resolver.includes('RESOLVE_REV_NAME') && resolver.includes('cacheSet'), 'per-input cache keyed by catalogue revision');
    assert.ok(resolver.includes('reasoningOff: true') && resolver.includes('temperature: 0') && resolver.includes('json: true'), 'JSON mode, temp 0, no reasoning burn');
    assert.ok(resolverPure.includes("catalogue:resolve:v3:"), 'resolver cache prefix v3 (stale v2 misses ignored)');
    assert.ok(resolverPure.includes('RESOLVE_MISS_TTL_MS') && resolver.includes('RESOLVE_MISS_TTL_MS'), 'misses use a short TTL');
    assert.ok(resolverPure.includes('ALWAYS return 1-5 plausible active productIds in \"alternatives\"'), 'ambiguous lines must return inferred alternatives');
    assert.ok(resolverPure.includes('Never leave alternatives empty when the product family is in the catalogue'), 'ambiguous catalogue families must never return empty alternatives');
    assert.ok(catalogLive.includes('bumpRev(RESOLVE_REV_NAME)'), 'catalogue writes must invalidate resolver cache revisions');
    assert.ok(!resolver.includes('lookupDeterministic') && !resolver.includes('lookupToken'), 'no deterministic matcher tiers');
    assert.ok(!resolver.includes('rankProducts') && !resolverPure.includes('aliases.some'), 'aliases are hints only, never code matching');
  });

  it('no new write endpoint — selection rides the existing PATCH', () => {
    assert.ok(!/app\.(post|put|patch|delete)\(['"]\/api\/enquiries\/product-rates/.test(routes), 'lookup must stay a GET; writes ride PATCH /api/enquiries/:id');
    assert.ok(mod.includes('Quote imported from Product Line') || proc.includes('Quote imported from Product Line') || mgmt.includes('Quote imported from Product Line'), 'trace stamp must exist on the write path');
  });

  it('known-rates response shape threads spec/qty and full-catalogue manual pick', () => {
    assert.ok(api.includes('spec') && api.includes('qty'), 'spec/qty must thread from the picker to the endpoint');
    assert.ok(api.includes('catalogue') && api.includes('source: \'exact\' | \'ai\' | null'), 'wire shape mirrors product-rates');
  });
});

describe('frontend: one shared picker, privileged surfaces only', () => {
  it('domain api owns the fetch (components never spell the path)', () => {
    assert.ok(api.includes('/api/enquiries/product-rates'), 'fetchKnownRates must live in @/enquiry/api');
    assert.ok(api.includes('product-rates.ts'), 'api must name its backend mirror');
    assert.ok(!picker.includes('fetch('), 'picker must go through the domain api');
  });

  it('picker shows AI suggestions and a manual full-catalogue pick on a miss', () => {
    assert.ok(picker.includes('AI suggestions'), 'validated AI suggestions are offered');
    assert.ok(picker.includes('full Product Line catalogue'), 'manual full-catalogue pick exists');
    assert.ok(picker.includes('source === "ai"'), 'AI-matched rows are labelled');
    assert.ok(!picker.includes('KnownRateCandidate'), 'no stale candidate shape');
  });

  it('picker mounted on procurement (Add this quote) only', () => {
    assert.ok(proc.includes('KnownRatesPicker'), 'procurement card must mount the picker');
    assert.ok(proc.includes('Add this quote'), 'procurement action is quote insert');
    assert.ok(proc.includes("onLoopOpen(\"note\"") || proc.includes("onLoopOpen('note'"), 'procurement insert stamps the trace note');
  });

  it('picker mounted on management (staged Use this rate + decide) only', () => {
    assert.ok(mgmt.includes('KnownRatesPicker'), 'management panel must mount the picker');
    assert.ok(mgmt.includes('Use this rate'), 'management action inserts AND decides');
    assert.ok(mgmt.includes('stagedRates'), 'management stages through buildItems — never a second save path');
  });

  it('never on the sales surface; sales redaction intact', () => {
    assert.ok(!salesSurf.includes('KnownRatesPicker'), 'sales must never see vendor names');
    const strip = beread(['modules', 'enquiries', 'scopes.ts']);
    assert.ok(strip.includes('stripMarginFields'), 'sales redaction stays the enforcement point');
  });
});
