// enquiry-ai-inferred-products.test.mjs — Guard: AI inferred products picker
// + selection-triggered required-spec re-check.
//
// Founder decision 2026-12-21: when the AI resolver is ambiguous between
// catalogue products it must return validated inferred products; sales picks
// one (or explicitly keeps the item unclassified); selecting one re-runs the
// live required-spec AI check for the chosen product, creates AI flags for
// missing specs and stores a verification remark. Completely unrelated items
// stay plain Uncategorized with no candidates and no picker.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const SRC = join(BACKEND_DIR, 'src');
const FE = join(BACKEND_DIR, '..', 'founder-os_frontend', 'src');
const beread = (p) => readFileSync(join(SRC, ...p), 'utf8');
const feread = (p) => readFileSync(join(FE, ...p), 'utf8');

const specPure = await import(bundleToFile(join(SRC, 'modules', 'enquiries', 'spec-check-pure.ts')));
const parseMod = await import(bundleToFile(join(SRC, 'modules', 'enquiries', 'parse.ts')));

describe('pure: inferred candidate parsing + spec-check verdicts', () => {
  it('parseAiInferredProducts validates, dedupes and caps at 5', () => {
    assert.equal(parseMod.parseAiInferredProducts([]), undefined);
    assert.equal(parseMod.parseAiInferredProducts([{ id: '', name: 'x' }]), undefined);
    const list = parseMod.parseAiInferredProducts([
      { id: 'pi_a', name: 'Pulley A', category: 'power_transmission_elements' },
      { id: 'pi_a', name: 'Dup' },
      { id: 'pi_b', name: 'Pulley B' },
      { id: 'pi_c', name: 'Pulley C' },
      { id: 'pi_d', name: 'Pulley D' },
      { id: 'pi_e', name: 'Pulley E' },
      { id: 'pi_f', name: 'Pulley F' },
    ]);
    assert.equal(list.length, 5);
    assert.deepEqual(list.map((x) => x.id), ['pi_a', 'pi_b', 'pi_c', 'pi_d', 'pi_e']);
    assert.equal(parseMod.parseClassificationMark('unclassified'), 'unclassified');
    assert.equal(parseMod.parseClassificationMark('classified'), undefined);
  });

  it('valid verdict returns missing questions; invalid verdict yields no flags', () => {
    const qs = [
      { key: 'size', question: 'Size', productId: 'pi_pulley' },
      { key: 'bore', question: 'Bore (mm)', productId: 'pi_pulley' },
    ];
    const entries = [{ item: { name: 'Pulley', spec: '16 inch' }, questions: qs }];
    const ok = specPure.computeSpecCheckResults([{ missing: [1] }], entries);
    assert.deepEqual(ok[0].missing.map((m) => m.key), ['bore']);
    assert.deepEqual(ok[0].kypMissing, ['Bore (mm)']);
    assert.equal(ok[0].kypComplete, false);

    const none = specPure.computeSpecCheckResults([{ missing: [] }], entries);
    assert.equal(none[0].missing.length, 0);
    assert.equal(none[0].kypComplete, true);

    const bad = specPure.computeSpecCheckResults([{ nope: true }], entries);
    assert.equal(bad[0].missing, null);
    assert.deepEqual(bad[0].kypMissing, ['Size', 'Bore (mm)']);
    assert.equal(bad[0].kypComplete, false);
    assert.equal(specPure.computeSpecCheckResults(null, entries)[0].missing, null);
  });

  it('remark states complete / missing / unavailable clearly', () => {
    assert.equal(
      specPure.specCheckRemark({ missing: [], kypMissing: [], kypComplete: true }, 2),
      'AI spec check: all required specs complete',
    );
    assert.match(
      specPure.specCheckRemark({ missing: [{ key: 'bore', question: 'Bore (mm)' }], kypMissing: ['Bore (mm)'], kypComplete: false }, 2),
      /AI spec check: missing 1 — Bore \(mm\)/,
    );
    assert.match(specPure.specCheckRemark({ missing: null, kypMissing: ['Size'] }, 1), /unavailable/);
    assert.match(specPure.specCheckRemark({ missing: [], kypMissing: [] }, 0), /no required specs/);
  });

  it('spec text includes item wording and remarks', () => {
    const text = specPure.specTextForItem({ name: 'Pulley', spec: '16 inch', remark: 'client says B section', qty: '9' });
    assert.ok(text.includes('Pulley') && text.includes('16 inch') && text.includes('client says B section') && text.includes('9'));
  });
});

describe('backend: inferred products + classify endpoint', () => {
  it('item types/parse/store/update preserve server-owned inference fields', () => {
    const types = beread(['modules', 'enquiries', 'types.ts']);
    const parse = beread(['modules', 'enquiries', 'parse.ts']);
    const storePure = beread(['modules', 'enquiries', 'store-parts', 'pure.ts']);
    const upd = beread(['modules', 'enquiries', 'update-parts', 'pure.ts']);
    assert.ok(types.includes('aiInferredProducts?: AiInferredProduct[]') && types.includes("classificationMarked?: 'unclassified'"));
    assert.ok(types.includes('aiSpecRemark?: string') && types.includes('aiSpecCheckedAt?: string'));
    assert.ok(parse.includes('parseAiInferredProducts') && parse.includes('parseClassificationMark'));
    assert.ok(storePure.includes('aiInferredProducts: parseAiInferredProducts') && storePure.includes('classificationMarked: parseClassificationMark'));
    assert.ok(upd.includes("for (const k of ['aiInferredProducts', 'classificationMarked', 'aiSpecRemark', 'aiSpecCheckedAt']"));
  });

  it('intake/reclassify store validated inferred products and skip marked rows', () => {
    const io = beread(['modules', 'enquiries', 'vision-intake-parts', 'io.ts']);
    const rec = beread(['modules', 'enquiries', 'reclassify.ts']);
    assert.ok(io.includes("classificationMarked === 'unclassified'") && io.includes('return false'));
    assert.ok(io.includes('aiInferredProducts: productIds[li] ? undefined : inferred[li]'));
    assert.ok(io.includes('r.suggestions ?? []') && io.includes('slice(0, 5)'));
    assert.ok(rec.includes('newInferred') && rec.includes('candidateChanged') && rec.includes('classificationMarked'));
    assert.ok(rec.includes('next.aiInferredProducts = p.newInferred'));
  });

  it('classify endpoint validates live product and re-runs spec check + remark', () => {
    const mod = beread(['modules', 'enquiries', 'classify-item.ts']);
    const route = beread(['worker', 'routes', 'enquiries.ts']);
    assert.ok(mod.includes('getLiveCatalog') && mod.includes('active !== false'), 'product must be active in live catalogue');
    assert.ok(mod.includes('listRequiredQuestions(product.id)') && mod.includes('evaluateItemSpec'), 're-runs live required-spec AI check');
    assert.ok(mod.includes('mergeAiSpecFlags') && mod.includes('aiSpecProgress'), 'creates AI flags + completeness');
    assert.ok(mod.includes('specCheckRemark') && mod.includes('aiSpecCheckedAt'), 'stores verification remark');
    assert.ok(mod.includes("classificationMarked: 'unclassified'") && mod.includes("delete nextItem.aiInferredProducts"), 'keep-unclassified persists + clears prompt');
    assert.ok(route.includes("'/api/enquiries/:id/classify-item'") && route.includes('isRestrictedViewer'), 'worker endpoint auth-gated');
    assert.ok(route.includes('classifyEnquiryItem') && route.includes('LiveEvent.Enquiries'), 'thin route + live broadcast');
  });

  it('nothing heuristic was reintroduced', () => {
    const mod = beread(['modules', 'enquiries', 'classify-item.ts']);
    assert.ok(!/matchCatalogueProducts|rankProducts|resolveProduct\(|lookupDeterministic/.test(mod));
  });
});

describe('frontend: AI inferred products picker on sales surface', () => {
  it('picker labels inferred products, allows pick or keep unclassified, no fetch', () => {
    const picker = feread(['components', 'AiInferredProducts.tsx']);
    assert.ok(picker.includes('AI inferred products'));
    assert.ok(picker.includes('Keep unclassified') && picker.includes('onPick(null)') || picker.includes('pick(null)'));
    assert.ok(!picker.includes('fetch('), 'component never fetches');
  });

  it('mounted on editable uncategorized items with candidates (not marked), shows remark', () => {
    const sec = feread(['components', 'SpecificationsSection.tsx']);
    assert.ok(sec.includes('AiInferredProducts'));
    assert.ok(sec.includes('editable && isUncat && !(it as any).classificationMarked && onClassifyItem'));
    assert.ok(sec.includes('aiInferredProducts'));
    assert.ok(!sec.includes('aiSpecRemark'), 'AI spec verification remark line stays out of sales card');
    assert.ok(!sec.includes('isUncat ? "Uncategorized" : cat'), 'sales category chip removed');
    assert.ok(!sec.includes('Needs ${missingCount}'), 'sales Needs N details chip removed');
    assert.ok(!sec.includes('Complete the spec above to see price'), 'sales completeness price-gate line removed');
  });

  it('domain api + hook wire the classify endpoint', () => {
    const api = feread(['enquiry', 'api.ts']);
    const hook = feread(['hooks', 'useEnquiryData.ts']);
    const tracker = feread(['components', 'EnquiryTracker.tsx']);
    const norm = feread(['enquiry', 'normalize.ts']);
    assert.ok(api.includes('/api/enquiries/${enquiryId}/classify-item') && api.includes("action?: \"unclassified\""));
    for (const field of ['aiInferredProducts', 'classificationMarked', 'aiSpecRemark', 'aiSpecCheckedAt', 'productId', 'kypItem', 'kypMissing', 'kypComplete']) {
      assert.ok(norm.includes(field + ':'), `toEnquiry must preserve ${field}`);
    }
    assert.ok(hook.includes('classifyItem') && hook.includes('/classify-item'));
    assert.ok(tracker.includes('handleClassifyItem') && tracker.includes('onClassifyItem'));
  });
});
