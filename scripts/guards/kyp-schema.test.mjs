// kyp-schema.test.mjs — Guard: the KYP schema file (v3) is the sole truth for
// products, their category, their aliases/discovery words and the spec-ask.
//
// Founder decision 2026-12-01: `resources/json/kyp/bui_milling_vendor_kyp_schema_v3.json`
// is the source; the system runs on two GENERATED artifacts:
//   · founder-os_backend/src/automations/product-line/kyp-catalog.ts
//   · founder-os_backend/migrations/0192_kyp_catalog_v3_seed.sql
// This guard fails when either drifts from the JSON, or when the JSON itself
// breaks the shape the runtime relies on.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const SCHEMA_PATH = join(REPO_ROOT, 'resources', 'json', 'kyp', 'bui_milling_vendor_kyp_schema_v3.json');
const CATALOG_TS = join(BACKEND_DIR, 'src', 'automations', 'product-line', 'kyp-catalog.ts');
const SEED_PATH = join(BACKEND_DIR, 'migrations', '0192_kyp_catalog_v3_seed.sql');

const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
const seedSql = readFileSync(SEED_PATH, 'utf8');

let products = [];
let byKey = new Map();

before(async () => {
  // Bundle the generated catalog so the guard reads what the Worker reads.
  const mod = await import(pathToFileURL(bundleToFile(CATALOG_TS)).href);
  products = mod.KYP_PRODUCTS;
  byKey = new Map(products.map((p) => [p.key, p]));
});

describe('kyp schema v3 — generated artifacts are current', () => {
  it('catalog + seed migration match the schema file', () => {
    execFileSync('node', [join(BACKEND_DIR, 'scripts', 'gen-kyp-catalog.mjs'), '--check'], {
      cwd: BACKEND_DIR,
      stdio: 'pipe',
    });
  });
});

describe('kyp schema v3 — shape the runtime depends on', () => {
  it('every allOf branch has a definition, a category and aliases', () => {
    const branches = schema.allOf ?? [];
    assert.equal(branches.length, Object.keys(schema.definitions).length, 'one branch per product');
    for (const b of branches) {
      const key = b.if.properties.product_key.const;
      assert.ok(schema.definitions[key], `${key}: definitions entry`);
      const cat = b.then.properties.category;
      assert.ok(cat?.const || (cat?.enum && cat.enum.length), `${key}: category bound`);
      assert.ok((b.then.properties.aliases?.default ?? []).length >= 1, `${key}: aliases default`);
      assert.equal(b.then.properties.specs.$ref, `#/definitions/${key}`, `${key}: specs ref`);
    }
  });

  it('catalog covers every product exactly once, with a real category', () => {
    const keys = schema.allOf.map((b) => b.if.properties.product_key.const).sort();
    assert.deepEqual(products.map((p) => p.key), keys);
    const cats = new Set(schema.properties.category.enum);
    for (const p of products) {
      assert.ok(cats.has(p.category), `${p.key}: category ${p.category} is in the enum`);
      assert.ok(p.categories.includes(p.category), `${p.key}: seeded category is one the schema allows`);
      assert.ok(p.label && p.label.length > 2, `${p.key}: human label`);
    }
  });

  it('spec contracts are typed and consistent (required ⊆ props, rules target real keys)', () => {
    for (const p of products) {
      for (const req of p.required) assert.ok(p.props[req], `${p.key}: required ${req} has a prop`);
      for (const [key, prop] of Object.entries(p.props)) {
        assert.ok(
          ['string', 'number', 'integer', 'boolean', 'array'].includes(prop.type),
          `${p.key}.${key}: type`,
        );
        assert.ok(prop.label, `${p.key}.${key}: label`);
        if (prop.enum) assert.ok(prop.enum.length > 0, `${p.key}.${key}: enum not empty`);
      }
      for (const rule of p.rules) {
        assert.ok(p.props[rule.key], `${p.key}: rule target ${rule.key} is a prop`);
      }
    }
  });

  it('the dual-category product seeds under conveying_accessories (founder call)', () => {
    const belt = byKey.get('transmission_belt');
    assert.ok(belt, 'transmission_belt present');
    assert.deepEqual(belt.categories.slice().sort(), ['conveying_accessories', 'power_transmission_elements']);
    assert.equal(belt.category, 'conveying_accessories');
  });

  it('seed migration writes products + spec-ask rows with deterministic ids', () => {
    const productRows = seedSql.match(/^\('pi_/gm) ?? [];
    const guideRows = seedSql.match(/^\('kg_/gm) ?? [];
    assert.equal(productRows.length, products.length, 'one ProductItem row per product');
    const specCount = products.reduce((n, p) => n + Object.keys(p.props).length, 0);
    assert.equal(guideRows.length, specCount, 'one KypGuide row per spec key');
    assert.ok(seedSql.includes('ON CONFLICT(id) DO UPDATE'), 're-runnable (upsert, never INSERT OR REPLACE)');
    assert.ok(!/INSERT OR REPLACE/i.test(seedSql), 'never INSERT OR REPLACE');
  });
});

describe('kyp schema v3 — the spec typechecker the writes run through', () => {
  let kyp;
  before(async () => {
    const mod = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'kyp-schema.ts'))).href);
    kyp = mod;
  });

  it('resolves a quote row to its schema product (seeded id, then label)', () => {
    assert.equal(kyp.resolveProductKey('pi_milling_fabric'), 'milling_fabric');
    assert.equal(kyp.resolveProductKey('some-uuid', 'Milling Fabric'), 'milling_fabric');
    assert.equal(kyp.resolveProductKey('some-uuid', 'Not A Product'), null);
  });

  it('accepts a clean spec set and rejects enum / range / if-then violations', () => {
    assert.equal(kyp.validateSpecs('milling_fabric', { grade: 'GG', grade_number: 10, width_cm: 115 }).ok, true);
    const badEnum = kyp.validateSpecs('milling_fabric', { grade: 'ZZ', grade_number: 10, width_cm: 115 });
    assert.equal(badEnum.ok, false);
    assert.match(badEnum.errors[0].message, /must be one of/);
    const badConditional = kyp.validateSpecs('milling_fabric', { grade: 'GG', grade_number: 5, width_cm: 115 });
    assert.equal(badConditional.ok, false);
    assert.match(badConditional.errors[0].message, /at least 6/);
    const badType = kyp.validateSpecs('milling_fabric', { grade: 'GG', grade_number: 'ten', width_cm: 115 });
    assert.equal(badType.ok, false);
  });

  it('reports required-but-empty specs and keeps brand inside the spec document', () => {
    const empty = kyp.validateSpecs('milling_fabric', {});
    // Keys, not labels — prepareRateSpecs (rate-specs.ts) maps them to questions
    // for missingSpecs so the UI can show the wording.
    assert.deepEqual(empty.missing, ['grade', 'grade_number', 'width_cm']);
    const withBrand = kyp.validateSpecs('milling_fabric', { grade: 'GG', grade_number: 10, width_cm: 115, brand: 'PIX' });
    assert.equal(withBrand.ok, true);
    assert.equal(withBrand.specs.brand, 'PIX');
    const unknown = kyp.validateSpecs('milling_fabric', { made_up_key: 'x' });
    assert.equal(unknown.ok, false);
  });

  it('envelope: enum unit, integer moq, positive price, lead-time range', () => {
    const clean = kyp.validateEnvelope({ unit: 'pcs', moq: '1', pricePerUnit: 100, deliveryDays: 1, deliveryMaxDays: 2, quotedAt: '2026-11-23' });
    assert.deepEqual(clean.errors, []);
    const badUnit = kyp.validateEnvelope({ unit: 'per mm' });
    assert.equal(badUnit.errors.length, 1);
    assert.deepEqual(kyp.validateEnvelope({}).missing, ['unit_of_sale', 'moq', 'price_per_unit', 'delivery_time_days', 'date_added']);
    const badRange = kyp.validateEnvelope({ deliveryDays: 3, deliveryMaxDays: 1 });
    assert.equal(badRange.errors.length, 1);
  });

  it('spec index rows carry typed numeric values', () => {
    const rows = kyp.specIndexRows({ width_mm: 1000, brand: 'PIX', grade: 'GG' });
    assert.deepEqual(rows.find((r) => r.attrKey === 'width_mm'), { attrKey: 'width_mm', valueText: '1000', valueNum: 1000 });
    assert.equal(rows.find((r) => r.attrKey === 'brand').valueNum, null);
  });
});

const exportMod = await import(
  pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'schema-export.ts'))).href
);
const buildKypSchema = exportMod.buildKypSchema;

describe('kyp export — D1 catalogue → downloadable schema', () => {

  const catalog = {
    categories: ['plansifter_accessories', 'conveying_accessories'],
    products: [
      {
        id: 'pi_milling_fabric', key: 'milling_fabric', label: 'Milling Fabric',
        category: 'plansifter_accessories', categories: ['plansifter_accessories'],
        aliases: ['nylon mesh'], ask: ['Grade?'],
        props: {
          grade: { type: 'string', label: 'Grade', enum: ['GG', 'XXX'] },
          grade_number: { type: 'integer', label: 'Grade Number', min: 1, max: 300 },
          width_cm: { type: 'number', label: 'Width (cm)', gt: 0 },
        },
        required: ['grade', 'grade_number', 'width_cm'],
        rules: [{ whenKey: 'grade', whenValue: 'GG', key: 'grade_number', min: 6, max: 74 }],
        active: true,
      },
      {
        id: 'pi_transmission_belt', key: 'transmission_belt', label: 'Transmission Belt',
        category: 'conveying_accessories',
        categories: ['power_transmission_elements', 'conveying_accessories'],
        aliases: ['flat drive patta'], ask: [],
        props: { width_mm: { type: 'number', label: 'Width (mm)', gt: 0 } },
        required: ['width_mm'], rules: [], active: true,
      },
    ],
  };

  it('rebuilds a loadable schema-shaped file (branches, refs, categories)', () => {
    const out = buildKypSchema(catalog);
    assert.equal(out.$schema, 'http://json-schema.org/draft-07/schema#');
    assert.equal(out.properties.product_key.enum.length, 2);
    assert.deepEqual(out.properties.category.enum, catalog.categories);
    assert.equal(out.allOf.length, 2);
    for (const branch of out.allOf) {
      const key = branch.if.properties.product_key.const;
      assert.ok(out.definitions[key], `${key}: definition`);
      assert.equal(branch.then.properties.specs.$ref, `#/definitions/${key}`);
      const cat = branch.then.properties.category;
      assert.ok(cat.const || cat.enum, `${key}: category bound`);
    }
    const belt = out.definitions.transmission_belt;
    assert.deepEqual(belt['x-aliases'], ['flat drive patta']);
    assert.deepEqual(belt.required, ['width_mm']);
    const fabric = out.definitions.milling_fabric;
    assert.deepEqual(fabric.properties.grade.enum, ['GG', 'XXX']);
    assert.equal(fabric.properties.width_cm.exclusiveMinimum, 0);
    assert.equal(fabric.allOf[0].if.properties.grade.const, 'GG');
    assert.equal(fabric.allOf[0].then.properties.grade_number.minimum, 6);
    for (const req of ['category', 'product_key', 'aliases', 'specs', 'price_per_unit']) {
      assert.ok(out.required.includes(req), `required ${req}`);
    }
  });
});

const filters = await import(
  pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'product-line', 'filters.ts'), { alias: { '@': FRONTEND_SRC } })).href
);

describe('rates sheet filters — server vocabulary + query building', () => {

  it('caps the page at 500 rows and repeats ?spec= per filter', () => {
    const q = new URLSearchParams(
      filters.toQuery(
        {
          ...filters.EMPTY_FILTERS,
          productId: 'pi_x',
          priceMin: '100',
          missing: "any",
          specs: [
            { key: 'brand', op: 'eq', value: 'PIX' },
            { key: 'width_mm', op: 'gte', value: '1000' },
            { key: 'material', op: 'in', value: 'ss, gi' },
            { key: 'thickness_mm', op: 'between', value: '2', value2: '5' },
          ],
        },
        2,
        5000,
      ),
    );
    assert.equal(q.get('limit'), '500', 'page size clamps to the sheet cap');
    assert.equal(q.get('page'), '2');
    assert.equal(q.get('productId'), 'pi_x');
    assert.equal(q.get('priceMin'), '100');
    assert.equal(q.get('missing'), '1');
    assert.deepEqual(q.getAll('spec'), [
      'brand:PIX',
      'width_mm:>=1000',
      'material:in:ss,gi',
      'thickness_mm:2..5',
    ]);
  });

  it('names every missing required field (specs from the live contract + envelope)', () => {
    const missing = filters.missingFields(
      { attrValues: { grade: 'GG' }, unit: '', moq: '', pricePerUnit: null, deliveryDays: null, quotedAt: '' },
      { props: { grade: { label: 'Grade' }, grade_number: { label: 'Grade Number' } }, required: ['grade', 'grade_number'] },
    );
    assert.deepEqual(missing, [
      'Grade Number',
      'Unit of sale',
      'MOQ',
      'Price per unit',
      'Delivery time',
      'Date added',
    ]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2026-11-23 v2: spec defaults, paste-import envelope, and one missing-field
// definition shared by the sheet and the drawer.
// ─────────────────────────────────────────────────────────────────────────────
const specDefault = await import(
  pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'spec-default.ts'))).href
);
const importParse = await import(
  pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'rate-import-parse.ts'))).href
);
const beMissing = await import(
  pathToFileURL(
    bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'service-parts', 'missing.ts')),
  ).href
);

describe('spec defaults — declared once, enforced everywhere', () => {
  it('the generator carries the schema default into the catalogue and the seed', () => {
    const catalog = readFileSync(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'kyp-catalog.ts'), 'utf8');
    const seed = readFileSync(join(BACKEND_DIR, 'migrations', '0192_kyp_catalog_v3_seed.sql'), 'utf8');
    assert.ok(/"default":/.test(catalog), 'compiled props keep the schema default');
    assert.ok(seed.includes('defaultValue'), 'the seed writes the defaultValue column');
    const parsed = JSON.parse(`[${catalog.split('export const KYP_PRODUCTS: KypProduct[] = [')[1].split('];')[0].trim().replace(/,$/, '')}]`);
    const withDefault = parsed.flatMap((p) => Object.entries(p.props)).filter(([, prop]) => prop.default !== undefined);
    assert.ok(withDefault.length >= 40, `expected the schema defaults to survive (got ${withDefault.length})`);
  });

  it('keeps the value type and refuses an enum member that does not exist', () => {
    assert.equal(specDefault.normalizeDefaultValue('pu', { type: 'string', enum: ['pu', 'gg'] }), '"pu"');
    assert.equal(specDefault.normalizeDefaultValue(5, { type: 'integer' }), '5');
    assert.equal(specDefault.normalizeDefaultValue('true', { type: 'boolean' }), 'true');
    assert.equal(specDefault.normalizeDefaultValue('', { type: 'string' }), null);
    assert.throws(
      () => specDefault.normalizeDefaultValue('XX', { type: 'string', enum: ['GG', 'XXX'] }),
      /not one of/,
    );
    assert.equal(specDefault.parseStoredDefault('"GG"'), 'GG');
    assert.equal(specDefault.parseStoredDefault('75'), 75);
    assert.equal(specDefault.parseStoredDefault(null), undefined);
  });

  it('the export round-trips the default onto the property', () => {
    const out = buildKypSchema({
      categories: ['plansifter_accessories'],
      products: [{
        id: 'pi_x', key: 'x', label: 'X', category: 'plansifter_accessories', categories: [],
        aliases: [], ask: [], required: [], rules: [], active: true,
        props: { grade: { type: 'string', label: 'Grade', enum: ['GG', 'XXX'], default: 'GG' } },
      }],
    });
    assert.equal(out.definitions.x.properties.grade.default, 'GG');
  });
});

describe('paste-import envelope — what a chat agent returns', () => {
  it('reads a fenced block, and tolerates prose around it', () => {
    const fenced = "Here you go:\n```json\n{\"rates\":[{\"product_key\":\"x\"}]}\n```\nAnything else?";
    assert.deepEqual(importParse.extractJsonPayload(fenced), { rates: [{ product_key: 'x' }] });
    const prose = 'Sure — {"rates":[{"product_key":"y"}]} done';
    assert.deepEqual(importParse.extractJsonPayload(prose), { rates: [{ product_key: 'y' }] });
    assert.throws(() => importParse.extractJsonPayload('not json at all'), /not valid JSON/);
    assert.throws(() => importParse.extractJsonPayload(''), /paste the JSON/);
  });

  it('accepts the three shapes and rejects anything else', () => {
    assert.equal(importParse.rowsOf({ rates: [1, 2] }).length, 2);
    assert.equal(importParse.rowsOf([1, 2, 3]).length, 3);
    assert.equal(importParse.rowsOf({ product_key: 'x' }).length, 1);
    assert.throws(() => importParse.rowsOf({ nothing: true }), /expected \{"rates"/);
  });
});

describe('missing fields — server and client never disagree', () => {
  const products = {
    props: { grade: { label: 'Grade' }, grade_number: { label: 'Grade Number' } },
    required: ['grade', 'grade_number'],
  };
  const cases = [
    { label: 'nothing answered', rate: { attrValues: {}, unit: '', moq: '', pricePerUnit: null, deliveryDays: null, quotedAt: '' } },
    { label: 'spec gap only', rate: { attrValues: { grade: 'GG' }, unit: 'meter', moq: '100', pricePerUnit: 120, deliveryDays: 5, quotedAt: '2026-11-20' } },
    { label: 'envelope gap only', rate: { attrValues: { grade: 'GG', grade_number: 40 }, unit: '', moq: null, pricePerUnit: 0, deliveryDays: 0, quotedAt: '2026-11-20' } },
    { label: 'complete', rate: { attrValues: { grade: 'GG', grade_number: 40 }, unit: 'meter', moq: '100', pricePerUnit: 120, deliveryDays: 5, quotedAt: '2026-11-20' } },
  ];

  it('returns the same labels in the same order as the frontend', () => {
    for (const c of cases) {
      assert.deepEqual(
        beMissing.missingFieldsFor(c.rate, products),
        filters.missingFields(c.rate, products),
        c.label,
      );
    }
  });

  it('a complete quote misses nothing', () => {
    assert.deepEqual(beMissing.missingFieldsFor(cases[3].rate, products), []);
    assert.equal(beMissing.missingFieldsFor(cases[0].rate, products).length, 7);
  });

  it('condition-aware missing fields agree and the drawer passes the conditions', () => {
    const conditional = {
      props: { ply_variant: { label: 'Ply Variant' }, thickness_mm: { label: 'Thickness (mm)' } },
      required: ['ply_variant'],
      conditions: [
        { key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '4_ply', effect: 'required' },
        { key: 'thickness_mm', whenKey: 'ply_variant', op: 'in', whenValues: ['2_ply', '6_ply'], effect: 'inactive' },
      ],
    };
    const base = { unit: 'pcs', moq: '1', pricePerUnit: 10, deliveryDays: 5, quotedAt: '2026-12-01' };
    const needsThickness = { ...base, attrValues: { ply_variant: '4_ply' } };
    const skipsThickness = { ...base, attrValues: { ply_variant: '2_ply' } };
    assert.deepEqual(beMissing.missingFieldsFor(needsThickness, conditional), ['Thickness (mm)']);
    assert.deepEqual(beMissing.missingFieldsFor(skipsThickness, conditional), []);
    for (const rate of [needsThickness, skipsThickness]) {
      assert.deepEqual(
        beMissing.missingFieldsFor(rate, conditional),
        filters.missingFields(rate, conditional),
      );
    }
    const drawer = readFileSync(join(FRONTEND_SRC, 'components', 'product-line', 'RateDrawer.tsx'), 'utf8');
    assert.match(drawer, /\{\s*props:\s*specs,\s*required,\s*conditions\s*\}/, 'RateDrawer passes conditions to missingFields');
    const detail = readFileSync(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'service-parts', 'rates-page.ts'), 'utf8');
    assert.match(detail, /conditions:\s*product\.conditions/, 'rate detail returns the live conditions');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2026-11-23 v3: batches, two-phase import, is_new_vendor.
// Pure assertions only — the D1 lifecycle is covered by the live smoke curl.
// ─────────────────────────────────────────────────────────────────────────────
const previewRows = await import(
  pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations/product-line', 'rate-import-parse.ts'))).href
);

describe('batch log + two-phase import', () => {
  const read = (p) => readFileSync(join(BACKEND_DIR, p), 'utf8');

  it('the batch table, the trace column and the index exist as a re-runnable migration', () => {
    const mig = read('migrations/0160_product_rate_batch.sql');
    assert.ok(/CREATE TABLE IF NOT EXISTS RateBatch/.test(mig), 'RateBatch is created idempotently');
    assert.ok(/idx_vendorrate_batch/.test(mig), 'quotes are indexed by batch');
    for (const col of ['rowCount', 'createdCount', 'failedCount', 'vendorNames', 'failures', 'status']) {
      assert.ok(mig.includes(col), `RateBatch carries ${col}`);
    }
    const schema = read('prisma/schema.prisma');
    assert.ok(/model RateBatch \{/.test(schema), 'prisma knows the trace table');
    assert.ok(/batchId\s+String\?/.test(schema), 'VendorRate keeps the trace column');
  });

  it('the importer is two-phase and never creates a vendor without a decision', () => {
    const src = read('src/automations/product-line/rate-import.ts');
    const writer = read('src/automations/product-line/rate-import-write.ts');
    const plan = read('src/automations/product-line/rate-import-plan.ts');
    assert.ok(/export async function previewImport/.test(src), 'preview phase exists');
    assert.ok(/RateBatch|createBatch/.test(src), 'imports are stamped with a batch');
    // Creation moved from a per-row `vendor.create` to ONE batched INSERT, so the
    // rule is enforced where the statement is planned: only an explicit `create`
    // decision ever queues a vendor row.
    assert.ok(/d\.action === 'create'/.test(writer), 'only an explicit create decision queues a vendor');
    const vendorInserts = plan
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && l.includes('INSERT INTO Vendor ('));
    assert.equal(vendorInserts.length, 1, 'exactly one vendor-creation statement');
    assert.ok(/decision\?\.action === 'map'/.test(writer), 'map-to-existing is honoured');
    assert.ok(/vendor skipped/.test(writer), 'skip rejects the row');
    assert.ok(/vendor not confirmed/.test(writer), 'silence is a failure, never a silent create');
  });

  it('a row flagged is_new_vendor is only a CANDIDATE (review decides)', () => {
    const src = read('src/automations/product-line/rate-import.ts');
    assert.ok(/is_new_vendor === true/.test(src), 'honours the agent flag');
    assert.ok(/newVendors/.test(src) && /isNewVendor/.test(src), 'candidates are surfaced for review');
    assert.ok(/not in the master and the agent did not mark it is_new_vendor/.test(src), 'unflagged unknown vendors fail loudly');
  });

  it('the prompt teaches the flag and the vendor fields', () => {
    const src = read('src/automations/product-line/prompt.ts');
    assert.ok(src.includes('"is_new_vendor": false'), 'output example carries the flag');
    assert.ok(/is_new_vendor": true/.test(src), 'rule tells the model when to set it true');
    assert.ok(/vendor_location/.test(src) && /contact_number_1/.test(src), 'new-vendor fields are named');
  });

  it('the rates sheet puts completeness next to the vendor and can filter a batch', () => {
    const sheet = readFileSync(join(FRONTEND_SRC, 'components', 'product-line', 'RatesSheet.tsx'), 'utf8');
    const header = sheet.slice(sheet.indexOf('["Product"'), sheet.indexOf('].map((h, i)'));
    assert.ok(header.indexOf('Completeness') > 0, 'completeness is a column');
    assert.ok(header.indexOf('Completeness') < header.indexOf('Brand'), 'completeness sits right after the vendor');
    assert.ok(/Complete/.test(sheet), 'complete rows read Complete with a tick');
    assert.ok(/rating the field|Needs \{fields.length\}/.test(sheet), 'the hover card explains what is missing');
    const filters = readFileSync(join(FRONTEND_SRC, 'product-line', 'filters.ts'), 'utf8');
    assert.ok(/batchId: string/.test(filters) && /p\.set\("batchId"/.test(filters), 'batch is a first-class filter');
    const be = read('src/automations/product-line/service-parts/rates-page.ts');
    assert.ok(/batchId\?: string/.test(be) && /r\.batchId = \?/.test(be), 'server filters by batch');
  });

  it('every product-line delete goes through a confirm panel', () => {
    const dir = join(FRONTEND_SRC, 'components', 'product-line');
    const expectConfirm = {
      'RateDrawer.tsx': 'Delete this vendor rate?',
      'SpecsEditor.tsx': 'Remove this spec?',
      'VendorsTab.tsx': 'Delete this vendor?',
      'ProductEditor.tsx': 'Delete this product?',
      'CategoryManager.tsx': 'Remove this category?',
      'BatchLogDrawer.tsx': 'Delete this batch?',
    };
    for (const [file, title] of Object.entries(expectConfirm)) {
      const src = readFileSync(join(dir, file), 'utf8');
      assert.ok(src.includes('ConfirmDialog'), `${file} imports the shared confirm dialog`);
      assert.ok(src.includes(title), `${file} asks "${title}"`);
    }
  });
});

// ── bulk paste write path: batched, INSERT-only ─────────────────────────────
// A 300-row paste used to run `createRate()` per row: ~14 network round trips
// each (vendor read, product read, INSERT, the shim's post-insert SELECT, one
// spec-index batch, 6 KV invalidations, 2 KV catalogue reads). The plan below is
// what replaced it — plain statements for `db.batch()`, no reads at all.
const PLAN_TS = join(BACKEND_DIR, 'src', 'automations', 'product-line', 'rate-import-plan.ts');
const PASTE_SPECS = { brand: 'PIX', width_mm: 1000, grade: 'GG' };
const PASTE_ROWS = Array.from({ length: 300 }, (_, i) => ({
  index: i + 1,
  id: 'vr_' + (i + 1),
  data: {
    id: 'vr_' + (i + 1),
    vendorId: 'v1',
    productId: 'pi_milling_fabric',
    attrValues: JSON.stringify(PASTE_SPECS),
    attrKey: 'brand=PIX|grade=GG|width_mm=1000',
    pricePerUnit: 120,
    discountPercent: 10,
    baseRate: 108,
    unit: 'meter',
    moq: '100',
    deliveryDays: 5,
    quotedAt: '2026-11-23T00:00:00.000Z',
    active: true,
    batchId: 'rb_x',
    createdAt: '2026-11-23T00:00:00.000Z',
    updatedAt: '2026-11-23T00:00:00.000Z',
  },
}));

describe('bulk paste — the write plan is batched, not per-row', () => {
  it('300 quotes = 300 rate INSERTs + 900 spec INSERTs, with zero reads', async () => {
    const plan = await import(pathToFileURL(bundleToFile(PLAN_TS)).href);
    const planned = PASTE_ROWS.map((r) => plan.planRateRow(r, '2026-11-23T00:00:00.000Z'));
    const stmts = planned.flatMap((p) => p.statements);
    assert.equal(planned.length, 300, 'one plan per accepted row');
    assert.equal(stmts.filter((s) => s.sql.startsWith('INSERT INTO VendorRate (')).length, 300);
    assert.equal(stmts.filter((s) => s.sql.startsWith('INSERT INTO VendorRateSpec')).length, 900, 'one index row per spec value');
    assert.equal(
      stmts.filter((s) => /^(SELECT|UPDATE|DELETE)/i.test(s.sql)).length,
      0,
      'a paste must never read or update per row — that is what made it slow',
    );
  });

  it('chunks by statement count and never splits a quote across batches', async () => {
    const plan = await import(pathToFileURL(bundleToFile(PLAN_TS)).href);
    const planned = PASTE_ROWS.map((r) => plan.planRateRow(r, '2026-11-23T00:00:00.000Z'));
    const chunks = plan.chunkPlannedRows(planned);
    const total = planned.reduce((n, p) => n + p.statements.length, 0);
    assert.ok(chunks.length >= Math.ceil(total / plan.IMPORT_STATEMENT_CHUNK), 'chunk count follows the statement cap');
    assert.ok(chunks.length < 80, 'a 300-row paste should need few D1 batches, got ' + chunks.length);
    const seen = chunks.flat().map((r) => r.index).sort((a, b) => a - b);
    assert.deepEqual(seen, PASTE_ROWS.map((r) => r.index), 'every row planned exactly once');
    for (const chunk of chunks) {
      const n = chunk.reduce((acc, r) => acc + r.statements.length, 0);
      const biggest = Math.max.apply(null, chunk.map((r) => r.statements.length));
      assert.ok(n <= Math.max(plan.IMPORT_STATEMENT_CHUNK, biggest), 'chunk stays within the cap (a single row may exceed it)');
    }
  });

  it('binds D1-safe params and inserts an approved vendor with active = 1', async () => {
    const plan = await import(pathToFileURL(bundleToFile(PLAN_TS)).href);
    const ins = plan.rateInsertStatement(PASTE_ROWS[0]);
    assert.ok(!ins.params.some((p) => typeof p === 'boolean'), 'booleans must be 1/0 for D1');
    assert.ok(ins.params.includes(1), 'active: true binds as 1');
    assert.equal(ins.sql.split('?').length - 1, ins.params.length, 'placeholder/param count matches');
    const vendor = plan.vendorInsertStatement({
      id: 'v_new', name: 'Shreeji Textiles', location: 'Ahmedabad', contactPerson: '', contactPhone1: '',
      contactPhone2: '', address: '', yearEstablished: null, vendorType: 'manufacturer', now: '2026-11-23T00:00:00.000Z',
    });
    assert.ok(vendor.sql.startsWith('INSERT INTO Vendor ('), 'vendor creation is one statement, not a read-then-write');
    assert.ok(vendor.sql.includes(', 1, '), 'active literal = 1');
  });
});


// ─────────────────────────────────────────────────────────────────────────────
// 2026-12-15: conditional field rules (required/optional/active/inactive).
// The founder example this locks: cotton_sieve_cleaner.ply_variant picks
// whether thickness_mm is required or inactive.
// ─────────────────────────────────────────────────────────────────────────────
const cond = await import(
  pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'spec-conditions.ts'))).href
);
const condFe = await import(
  pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'product-line', 'spec-conditions.ts'), { alias: { '@': FRONTEND_SRC } })).href
);
const kypMod2 = await import(
  pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'kyp-schema.ts'))).href
);
const matchMod2 = await import(
  pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'match.ts'))).href
);

/** ply_variant drives thickness_mm: required on 4_ply, inactive otherwise. */
const PLY_RULES = [
  { key: 'thickness_mm', whenKey: 'ply_variant', op: 'in', whenValues: ['2_ply', '6_ply'], effect: 'inactive' },
  { key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '4_ply', effect: 'required' },
];
const PLY_CONTRACT = {
  props: { ply_variant: {}, thickness_mm: {}, length_mm: {} },
  required: ['ply_variant'],
  conditions: PLY_RULES,
};

describe('conditional fields — the ply/thickness example', () => {
  it('parses only rule-shaped objects (bounds rules stay bounds)', () => {
    const list = cond.parseConditions([
      { whenKey: 'grade', whenValue: 'GG', key: 'grade_number', min: 6, max: 74 },
      ...PLY_RULES,
      { key: 'x', whenKey: 'y', op: 'nope', effect: 'required' },
      { key: 'x', whenKey: 'x', op: 'eq', whenValue: '1', effect: 'required' },
    ]);
    assert.equal(list.length, 2, 'two real rules, junk and self-reference dropped');
    assert.deepEqual(cond.boundsRulesOf([{ whenKey: 'grade', whenValue: 'GG', key: 'grade_number', min: 6 }]).length, 1);
    assert.equal(cond.boundsRulesOf(PLY_RULES).length, 0, 'a rule is never mistaken for a bound');
  });

  it('4_ply makes thickness required; 2_ply/6_ply make it inactive', () => {
    const four = cond.fieldState(PLY_RULES, 'thickness_mm', { ply_variant: '4_ply' }, false);
    assert.deepEqual(four, { active: true, required: true });
    const two = cond.fieldState(PLY_RULES, 'thickness_mm', { ply_variant: '2_ply' }, false);
    assert.deepEqual(two, { active: false, required: false }, 'inactive and never required');
    const six = cond.fieldState(PLY_RULES, 'thickness_mm', { ply_variant: '6_ply' }, false);
    assert.deepEqual(six, { active: false, required: false });
  });

  it('the spec\'s own required checkbox still applies when no rule matches', () => {
    assert.deepEqual(cond.fieldState(PLY_RULES, 'length_mm', { ply_variant: '4_ply' }, true), { active: true, required: true });
    assert.deepEqual(cond.fieldState(PLY_RULES, 'length_mm', { ply_variant: '4_ply' }, false), { active: true, required: false });
  });

  it('optional overrides a base-required field', () => {
    const rules = [{ key: 'notes', whenKey: 'ply_variant', op: 'notempty', effect: 'optional' }];
    assert.deepEqual(cond.fieldState(rules, 'notes', { ply_variant: '4_ply' }, true), { active: true, required: false });
    assert.deepEqual(cond.fieldState(rules, 'notes', {}, true), { active: true, required: true });
  });

  it('inactive is terminal: no rule order can make an inactive field required', () => {
    const rules = [
      { key: 'k', whenKey: 't', op: 'eq', whenValue: 'v', effect: 'required' },
      { key: 'k', whenKey: 't', op: 'eq', whenValue: 'v', effect: 'inactive' },
    ];
    assert.deepEqual(cond.fieldState(rules, 'k', { t: 'v' }, false), { active: false, required: false });
    assert.deepEqual(cond.fieldState([...rules].reverse(), 'k', { t: 'v' }, false), { active: false, required: false });
  });

  it('a later `active` rule re-activates, and last match wins per dimension', () => {
    const rules = [
      { key: 'k', whenKey: 't', op: 'eq', whenValue: 'v', effect: 'inactive' },
      { key: 'k', whenKey: 't', op: 'eq', whenValue: 'v', effect: 'active' },
      { key: 'k', whenKey: 't', op: 'eq', whenValue: 'v', effect: 'required' },
    ];
    assert.deepEqual(cond.fieldState(rules, 'k', { t: 'v' }, false), { active: true, required: true });
  });

  it('"is not one of" keeps a field inactive until a listed value is chosen', () => {
    const rules = [{ key: 'thickness_mm', whenKey: 'ply_variant', op: 'notin', whenValues: ['4_ply'], effect: 'inactive' }];
    assert.equal(cond.fieldState(rules, 'thickness_mm', {}, false).active, false, 'nothing chosen yet');
    assert.equal(cond.fieldState(rules, 'thickness_mm', { ply_variant: '2_ply' }, false).active, false);
    assert.deepEqual(cond.fieldState(rules, 'thickness_mm', { ply_variant: '4_ply' }, false), { active: true, required: false });
  });

  it('array triggers match on any selected option', () => {
    const rules = [{ key: 'wheat_pct', whenKey: 'grains', op: 'hasany', whenValues: ['wheat', 'barley'], effect: 'required' }];
    assert.equal(cond.conditionMatches(rules[0], { grains: ['rice', 'wheat'] }), true);
    assert.equal(cond.conditionMatches(rules[0], { grains: ['rice'] }), false);
    const one = [{ key: 'wheat_pct', whenKey: 'grains', op: 'has', whenValue: 'wheat', effect: 'required' }];
    assert.equal(cond.conditionMatches(one[0], { grains: ['wheat'] }), true);
  });

  it('requiredKeys is active+required only, in catalogue order', () => {
    assert.deepEqual(cond.requiredKeys(PLY_CONTRACT, { ply_variant: '4_ply' }), ['ply_variant', 'thickness_mm']);
    assert.deepEqual(cond.requiredKeys(PLY_CONTRACT, { ply_variant: '2_ply' }), ['ply_variant']);
  });

  it('the frontend mirror agrees rule for rule', () => {
    const seen = [
      { ply_variant: '4_ply' }, { ply_variant: '2_ply' }, { ply_variant: '6_ply' }, {},
    ];
    for (const doc of seen) {
      assert.deepEqual(
        condFe.requiredKeys(PLY_CONTRACT, doc),
        cond.requiredKeys(PLY_CONTRACT, doc),
        JSON.stringify(doc),
      );
      assert.deepEqual(
        [...condFe.activeKeys(PLY_CONTRACT, doc)].sort(),
        [...cond.activeKeys(PLY_CONTRACT, doc)].sort(),
        JSON.stringify(doc),
      );
    }
  });
});

describe('conditional fields — the operator set per trigger type', () => {
  const rule = (over) => ({ key: 'target', whenKey: 'trigger', effect: 'required', ...over });

  it('numbers compare (more/at least/less/at most) and ranges', () => {
    assert.equal(cond.fieldState([rule({ op: 'gt', whenValue: '8' })], 'target', { trigger: 10 }, false).required, true);
    assert.equal(cond.fieldState([rule({ op: 'gt', whenValue: '8' })], 'target', { trigger: 8 }, false).required, false);
    assert.equal(cond.fieldState([rule({ op: 'gte', whenValue: '8' })], 'target', { trigger: 8 }, false).required, true);
    assert.equal(cond.fieldState([rule({ op: 'lt', whenValue: '100' })], 'target', { trigger: 99 }, false).required, true);
    assert.equal(cond.fieldState([rule({ op: 'lte', whenValue: '100' })], 'target', { trigger: 100 }, false).required, true);
    assert.equal(cond.fieldState([rule({ op: 'between', whenValues: ['8', '100'] })], 'target', { trigger: 50 }, false).required, true);
    assert.equal(cond.fieldState([rule({ op: 'between', whenValues: ['8', '100'] })], 'target', { trigger: 101 }, false).required, false);
    assert.equal(cond.fieldState([rule({ op: 'between', whenValues: ['100', '8'] })], 'target', { trigger: 50 }, false).required, true, 'order does not matter');
  });

  it('a non-numeric answer never satisfies a numeric rule', () => {
    assert.equal(cond.fieldState([rule({ op: 'gte', whenValue: '8' })], 'target', { trigger: 'thin' }, false).required, false);
    assert.equal(cond.fieldState([rule({ op: 'gte', whenValue: '8' })], 'target', {}, false).required, false);
  });

  it('numbers take a value list (8 or 100)', () => {
    const rules = [rule({ op: 'in', whenValues: ['8', '100'] })];
    assert.equal(cond.fieldState(rules, 'target', { trigger: '8' }, false).required, true);
    assert.equal(cond.fieldState(rules, 'target', { trigger: 100 }, false).required, true);
    assert.equal(cond.fieldState(rules, 'target', { trigger: 50 }, false).required, false);
  });

  it('text matches on substrings, case-insensitively', () => {
    const contains = [rule({ op: 'contains', whenValue: 'MS' })];
    assert.equal(cond.fieldState(contains, 'target', { trigger: 'mild steel ms plate' }, false).required, true);
    assert.equal(cond.fieldState(contains, 'target', { trigger: 'GI sheet' }, false).required, false);
    const starts = [rule({ op: 'startswith', whenValue: 'ss_' })];
    assert.equal(cond.fieldState(starts, 'target', { trigger: 'SS_304' }, false).required, true);
    assert.equal(cond.fieldState(starts, 'target', { trigger: 'ms_304' }, false).required, false);
  });

  it('drops a numeric op with a non-numeric value and a text op with no value', () => {
    assert.equal(cond.parseCondition({ key: 'a', whenKey: 'b', op: 'gte', whenValue: 'wide', effect: 'required' }), null);
    assert.equal(cond.parseCondition({ key: 'a', whenKey: 'b', op: 'contains', whenValue: '', effect: 'required' }), null);
    assert.equal(cond.parseCondition({ key: 'a', whenKey: 'b', op: 'between', whenValues: ['8'], effect: 'required' }), null);
    assert.deepEqual(
      cond.parseCondition({ key: 'a', whenKey: 'b', op: 'between', whenValues: ['8', '100'], effect: 'required' }),
      { key: 'a', whenKey: 'b', op: 'between', whenValues: ['8', '100'], effect: 'required' },
    );
  });

  it('is answered / is not answered match on presence of the trigger answer', () => {
    const answered = [rule({ op: 'notempty' })];
    const unanswered = [rule({ op: 'empty' })];
    for (const blank of [{}, { trigger: '' }, { trigger: '   ' }, { trigger: null }, { trigger: [] }]) {
      assert.equal(cond.fieldState(answered, 'target', blank, false).required, false);
      assert.equal(cond.fieldState(unanswered, 'target', blank, false).required, true, JSON.stringify(blank));
    }
    for (const value of [{ trigger: '4_ply' }, { trigger: 8 }, { trigger: ['wheat'] }, { trigger: true }]) {
      assert.equal(cond.fieldState(answered, 'target', value, false).required, true);
      assert.equal(cond.fieldState(unanswered, 'target', value, false).required, false, JSON.stringify(value));
    }
    assert.deepEqual(
      cond.parseCondition({ key: 'target', whenKey: 'trigger', op: 'empty', effect: 'inactive' }),
      { key: 'target', whenKey: 'trigger', op: 'empty', effect: 'inactive' },
    );
  });

  it('the condition builder offers "is not answered" for every trigger type', () => {
    const src = readFileSync(join(FRONTEND_SRC, 'components', 'product-line', 'SpecConditionValue.tsx'), 'utf8');
    assert.match(src, /empty:\s*"is not answered"/);
    const opsBlock = src.slice(src.indexOf('OPS_BY_TYPE'), src.indexOf('OP_LABEL'));
    for (const line of opsBlock.split('\n').filter((l) => l.includes('"notempty"'))) {
      assert.ok(line.includes('"empty"'), `empty is offered next to notempty: ${line.trim()}`);
    }
  });

  it('the frontend mirror matches every operator', () => {
    const cases = [
      { op: 'gt', whenValue: '8' }, { op: 'gte', whenValue: '8' }, { op: 'lt', whenValue: '8' }, { op: 'lte', whenValue: '8' },
      { op: 'between', whenValues: ['8', '100'] }, { op: 'in', whenValues: ['8', '100'] },
      { op: 'contains', whenValue: 'ms' }, { op: 'startswith', whenValue: 'ss' },
      { op: 'has', whenValue: 'wheat' }, { op: 'hasany', whenValues: ['wheat'] }, { op: 'notin', whenValues: ['4_ply'] },
      { op: 'notempty' }, { op: 'empty' },
    ];
    const docs = [{ trigger: 50 }, { trigger: '8' }, { trigger: 'MS plate' }, { trigger: ['wheat'] }, {}, { trigger: null }, { trigger: '' }, { trigger: [] }];
    for (const c of cases) {
      const parsedBe = cond.parseCondition({ key: 'target', whenKey: 'trigger', effect: 'required', ...c });
      const parsedFe = condFe.parseConditions([{ key: 'target', whenKey: 'trigger', effect: 'required', ...c }], 'target')[0] ?? null;
      assert.deepEqual(parsedFe, parsedBe, `${c.op} parses the same`);
      for (const doc of docs) {
        assert.equal(
          condFe.conditionMatches(parsedFe, doc),
          cond.conditionMatches(parsedBe, doc),
          `${c.op} on ${JSON.stringify(doc)}`,
        );
      }
    }
  });
});

describe('write path — rules are validated before D1', () => {
  const ctx = { keys: new Set(['ply_variant', 'thickness_mm', 'notes']) };

  it('drops unknown specs, self-references and bad ops', () => {
    const kept = cond.sanitizeConditions([
      ...PLY_RULES,
      { key: 'ghost', whenKey: 'ply_variant', op: 'eq', whenValue: 'x', effect: 'required' },
      { key: 'notes', whenKey: 'notes', op: 'notempty', effect: 'required' },
      { key: 'notes', whenKey: 'ply_variant', op: 'bogus', effect: 'required' },
      { key: 'notes', whenKey: 'ply_variant', op: 'notempty', effect: 'bogus' },
    ], ctx);
    assert.deepEqual(kept, PLY_RULES);
  });

  it('editing a rule keeps the numeric bounds stored on the same row', () => {
    const stored = [{ whenKey: 'ply_variant', whenValue: '4_ply', key: 'thickness_mm', min: 2, max: 8 }];
    const out = JSON.parse(cond.conditionsFor({ conditions: PLY_RULES }, ctx, stored));
    assert.deepEqual(out[0], stored[0], 'the bound survives verbatim');
    assert.equal(out.length, 3, 'bound + two field rules');
  });

  it('a request that touches neither field leaves condition alone', () => {
    assert.equal(cond.conditionsFor({ question: 'x' }, ctx, '[{"min":1}]'), undefined);
  });

  it('rejects an incomplete non-empty rule instead of silently wiping the stored condition', () => {
    const stored = [{ whenKey: 'ply_variant', whenValue: '4_ply', key: 'thickness_mm', min: 2 }];
    assert.throws(
      () => cond.conditionsFor({ conditions: [{ key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '', effect: 'required' }] }, ctx, stored),
      /condition rule/i,
    );
    assert.throws(
      () => cond.conditionsFor({ conditions: [{ key: 'ghost', whenKey: 'ply_variant', op: 'notempty', effect: 'required' }] }, ctx, stored),
      /condition rule/i,
    );
    // Explicit [] is the intentional clear-all path; bounds still survive.
    const cleared = JSON.parse(cond.conditionsFor({ conditions: [] }, ctx, stored));
    assert.deepEqual(cleared, [stored[0]]);
  });

  it('a completed non-choice rule persists (eq / gt / list / between)', () => {
    for (const rule of [
      { key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '4_ply', effect: 'required' },
      { key: 'thickness_mm', whenKey: 'ply_variant', op: 'gt', whenValue: '2', effect: 'required' },
      { key: 'thickness_mm', whenKey: 'notes', op: 'in', whenValues: ['a', 'b'], effect: 'required' },
      { key: 'thickness_mm', whenKey: 'notes', op: 'between', whenValues: ['2', '5'], effect: 'required' },
    ]) {
      const out = JSON.parse(cond.conditionsFor({ conditions: [rule] }, ctx, null));
      assert.equal(out[0].op, rule.op);
    }
  });
});

describe('conditional draft completeness (frontend mirror)', () => {
  it('only complete rules are savable — non-choice empty values are not', () => {
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '', effect: 'required' }), false);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '4_ply', effect: 'required' }), true);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'gt', whenValue: '', effect: 'required' }), false);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'gt', whenValue: '2', effect: 'required' }), true);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'gt', whenValue: 'abc', effect: 'required' }), false);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'in', whenValues: [''], effect: 'required' }), false);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'in', whenValues: ['8', '100'], effect: 'required' }), true);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'between', whenValues: ['1', ''], effect: 'required' }), false);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'between', whenValues: ['1', '5'], effect: 'required' }), true);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'has', whenValue: '', effect: 'required' }), false);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'has', whenValue: 'a', effect: 'required' }), true);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'notempty', effect: 'required' }), true);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'ply_variant', op: 'empty', effect: 'required' }), true);
    assert.equal(condFe.conditionRuleComplete({ key: 'thickness_mm', whenKey: 'thickness_mm', op: 'notempty', effect: 'required' }), false);
  });

  it('the builder debounces valid-only saves and the value inputs commit on change', () => {
    const builder = readFileSync(join(FRONTEND_SRC, 'components', 'product-line', 'SpecConditionBuilder.tsx'), 'utf8');
    assert.ok(builder.includes('conditionRuleComplete'), 'builder gates saves on completeness');
    assert.ok(builder.includes('setTimeout'), 'builder debounces typing');
    const value = readFileSync(join(FRONTEND_SRC, 'components', 'product-line', 'SpecConditionValue.tsx'), 'utf8');
    assert.ok(!value.includes('onBlur'), 'no blur-only saving in the condition value input');
  });
});

describe('unit enum is single-sourced', () => {
  it('prompt and KYP export both read UNIT_ENUM from kyp-schema', () => {
    const promptSrc = readFileSync(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'prompt.ts'), 'utf8');
    const exportSrc = readFileSync(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'schema-export.ts'), 'utf8');
    assert.match(promptSrc, /import \{ UNIT_ENUM \} from '\.\/kyp-schema'/);
    assert.match(promptSrc, /UNIT_ENUM\.join\(', '\)/);
    assert.match(exportSrc, /import \{ UNIT_ENUM \} from '\.\/kyp-schema'/);
    assert.match(exportSrc, /enum:\s*\[\.\.\.UNIT_ENUM\]/);
    assert.ok(!promptSrc.includes("piece, roll, set, litre"), 'stale unit list is gone');
    const units = kypMod2.UNIT_ENUM;
    assert.ok(units.includes('pcs') && units.includes('sq_meter') && units.includes('bale'));
    for (const unit of units) {
      assert.equal(kypMod2.validateEnvelope({ unit, moq: '1', pricePerUnit: 10, deliveryDays: 1, quotedAt: '2026-12-01' }).errors.length, 0, unit);
    }
  });
});

describe('the quote validator honours field state', () => {
  const product = {
    key: 'cotton_sieve_cleaner', label: 'Cotton Sieve Cleaner', category: 'plansifter_accessories',
    categories: ['plansifter_accessories'], aliases: [], ask: [],
    props: {
      ply_variant: { type: 'string', label: 'Ply Variant', enum: ['2_ply', '4_ply', '6_ply'] },
      thickness_mm: { type: 'number', label: 'Thickness (mm)', gt: 0 },
    },
    required: ['ply_variant'],
    rules: [],
    conditions: PLY_RULES,
  };

  it('4_ply without thickness is incomplete', () => {
    const check = kypMod2.validateSpecsFor(product, { ply_variant: '4_ply' });
    assert.deepEqual(check.missing, ['thickness_mm']);
  });

  it('2_ply keeps a stored thickness but never demands it', () => {
    const clean = kypMod2.validateSpecsFor(product, { ply_variant: '2_ply' });
    assert.deepEqual(clean.missing, [], 'inactive field is not missing');
    assert.equal(clean.ok, true);
    const kept = kypMod2.validateSpecsFor(product, { ply_variant: '2_ply', thickness_mm: 0.5 });
    assert.equal(kept.ok, true, 'an inactive field never blocks the save');
    assert.equal(kept.specs.thickness_mm, 0.5, 'and its value is kept');
  });

  it('an inactive field hides its type error too', () => {
    const bad = kypMod2.validateSpecsFor(product, { ply_variant: '6_ply', thickness_mm: 'nonsense' });
    assert.equal(bad.ok, true);
    assert.equal(bad.specs.thickness_mm, 'nonsense', 'raw preserved for when it re-activates');
  });
});

describe('chat + scoring follow the same state', () => {
  const guide = [
    { attrKey: 'ply_variant', question: 'Ply variant', guideNote: null, sortOrder: 0, isRequired: true, active: true, type: 'string', choices: ['2_ply', '4_ply', '6_ply'] },
    {
      attrKey: 'thickness_mm', question: 'Thickness (mm)', guideNote: null, sortOrder: 1, isRequired: false, active: true, type: 'number',
      condition: [
        { key: 'thickness_mm', whenKey: 'ply_variant', op: 'in', whenValues: ['2_ply', '6_ply'], effect: 'inactive' },
        { key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '4_ply', effect: 'required' },
      ],
    },
  ];

  it('asks thickness only when the chosen ply needs it', () => {
    assert.deepEqual(matchMod2.askableChecklist(guide, { ply_variant: '4_ply' }).map((g) => g.attrKey), ['ply_variant', 'thickness_mm']);
    assert.deepEqual(matchMod2.askableChecklist(guide, { ply_variant: '2_ply' }).map((g) => g.attrKey), ['ply_variant']);
  });

  it('an inactive spec never dilutes confidence', () => {
    const rate = {
      id: 'r1', productId: 'p1', attrValues: { ply_variant: '2_ply', thickness_mm: 3 },
      pricePerUnit: 100, unit: 'pcs', discountPercent: 0, moq: '1', deliveryDays: 5,
      imageUrl: null, quotedAt: '2026-12-01', active: true,
    };
    const rows = [
      { attrKey: 'ply_variant', question: 'Ply', guideNote: null, sortOrder: 0, isRequired: true, active: true },
      { attrKey: 'thickness_mm', question: 'Thickness', guideNote: null, sortOrder: 1, isRequired: true, active: true, condition: guide[1].condition },
    ];
    const scored = matchMod2.scoreRates([rate], 'p1', { ply_variant: '2_ply', thickness_mm: '9' }, rows);
    assert.equal(scored[0].confidence, 1, 'thickness is inactive, so it is not scored against');
  });
});

describe('KYP export round-trips field rules', () => {
  const catalog = {
    categories: ['plansifter_accessories'],
    products: [{
      id: 'pi_cotton_sieve_cleaner', key: 'cotton_sieve_cleaner', label: 'Cotton Sieve Cleaner',
      category: 'plansifter_accessories', categories: ['plansifter_accessories'], aliases: [], ask: [],
      props: {
        ply_variant: { type: 'string', label: 'Ply Variant', enum: ['2_ply', '4_ply', '6_ply'] },
        thickness_mm: { type: 'number', label: 'Thickness (mm)', gt: 0 },
      },
      required: ['ply_variant'],
      rules: [{ whenKey: 'ply_variant', whenValue: '4_ply', key: 'thickness_mm', min: 2, max: 8 }],
      conditions: PLY_RULES,
      active: true,
    }],
  };

  it('annotates the governed property with x-conditions', () => {
    const out = buildKypSchema(catalog);
    const prop = out.definitions.cotton_sieve_cleaner.properties.thickness_mm;
    assert.equal(prop['x-parent'], undefined, 'nesting is gone');
    assert.deepEqual(prop['x-conditions'], [
      { when: 'ply_variant', op: 'in', values: ['2_ply', '6_ply'], effect: 'inactive' },
      { when: 'ply_variant', op: 'eq', value: '4_ply', effect: 'required' },
    ]);
    assert.ok(out.definitions.cotton_sieve_cleaner.allOf, 'bounds rules still export as if/then');
  });

  it('regenerating from the exported file rebuilds the same rules', async () => {
    const gen = await import(pathToFileURL(join(BACKEND_DIR, 'scripts', 'gen-kyp-catalog.mjs')).href);
    const rebuilt = gen.build(buildKypSchema(catalog));
    assert.equal(rebuilt.length, 1);
    assert.deepEqual(rebuilt[0].conditions, PLY_RULES);
    assert.deepEqual(rebuilt[0].rules, catalog.products[0].rules);
    const withEmpty = { ...catalog, products: [{ ...catalog.products[0], conditions: [...PLY_RULES, { key: 'thickness_mm', whenKey: 'ply_variant', op: 'empty', effect: 'inactive' }] }] };
    assert.deepEqual(gen.build(buildKypSchema(withEmpty))[0].conditions.at(-1), {
      key: 'thickness_mm', whenKey: 'ply_variant', op: 'empty', effect: 'inactive',
    });
    assert.equal(rebuilt[0].parents, undefined, 'no parent links anywhere');
    const sql = gen.seedSql(rebuilt);
    assert.ok(sql.includes('"effect":"inactive"'), 'the rule lands in the seed condition column');
    assert.ok(!/parentKey/.test(sql), 'the seed no longer carries parentKey');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2026-12-15: optimistic catalogue patches. The dashboard paints a spec/product
// edit BEFORE the server answers; these pure helpers are what it paints with, so
// they must never lose the field rules or the counts.
// ─────────────────────────────────────────────────────────────────────────────
const optimistic = await import(
  pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'product-line', 'optimistic.ts'), { alias: { '@': FRONTEND_SRC } })).href
);

describe('optimistic patches — paint the edit, keep the contract', () => {
  const catalog = {
    categories: ['plansifter_accessories'],
    products: [{
      id: 'pi_cotton_sieve_cleaner', key: 'cotton_sieve_cleaner', label: 'Cotton Sieve Cleaner',
      category: 'plansifter_accessories', categories: ['plansifter_accessories'], aliases: [], ask: [],
      props: { ply_variant: { type: 'string', label: 'Ply Variant', enum: ['2_ply', '4_ply'] } },
      required: ['ply_variant'],
      rules: [],
      conditions: [],
      active: true,
    }],
  };
  const payload = {
    products: [{ id: 'pi_cotton_sieve_cleaner', category: 'plansifter_accessories', name: 'Cotton Sieve Cleaner', aliases: [], active: true, guideCount: 1, rateCount: 3, bestPrice: 10 }],
    guide: {
      pi_cotton_sieve_cleaner: [{
        id: 'kg_1', productId: 'pi_cotton_sieve_cleaner', attrKey: 'ply_variant', question: 'Ply Variant',
        guideNote: null, sortOrder: 0, isRequired: true, condition: null, type: 'string',
        enumJson: '["2_ply","4_ply"]', minNum: null, maxNum: null, defaultValue: null, active: true,
      }],
    },
    vendors: [],
    rateTotal: 3,
  };
  const thickness = {
    id: 'kg_2', productId: 'pi_cotton_sieve_cleaner', attrKey: 'thickness_mm', question: 'Thickness (mm)',
    guideNote: null, sortOrder: 1, isRequired: false, condition: null, type: 'number',
    enumJson: null, minNum: null, maxNum: null, defaultValue: null, active: true,
  };

  it('adding a spec lands in props, required and the payload guide at once', () => {
    const cat = optimistic.catalogWithGuide(catalog, 'pi_cotton_sieve_cleaner', thickness);
    assert.deepEqual(Object.keys(cat.products[0].props), ['ply_variant', 'thickness_mm']);
    const pay = optimistic.payloadWithGuide(payload, 'pi_cotton_sieve_cleaner', thickness, 'upsert');
    assert.equal(pay.guide.pi_cotton_sieve_cleaner.length, 2);
    assert.equal(pay.products[0].guideCount, 2, 'the product row count follows');
  });

  it('a rule edit lands in the catalogue conditions (the drawer reads those)', () => {
    const row = {
      ...thickness,
      condition: [{ key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '4_ply', effect: 'required' }],
    };
    const cat = optimistic.catalogWithGuide(catalog, 'pi_cotton_sieve_cleaner', row);
    assert.deepEqual(cat.products[0].conditions, row.condition);
    // and editing it again REPLACES rather than duplicates
    const again = optimistic.catalogWithGuide(cat, 'pi_cotton_sieve_cleaner', {
      ...row,
      condition: [{ key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '2_ply', effect: 'inactive' }],
    });
    assert.equal(again.products[0].conditions.length, 1);
  });

  it('removing a spec also drops rules that referenced it as a trigger', () => {
    const withRule = {
      ...catalog,
      products: [{
        ...catalog.products[0],
        conditions: [{ key: 'thickness_mm', whenKey: 'ply_variant', op: 'eq', whenValue: '4_ply', effect: 'required' }],
      }],
    };
    const cat = optimistic.catalogWithoutGuide(withRule, 'pi_cotton_sieve_cleaner', 'ply_variant');
    assert.deepEqual(cat.products[0].conditions, [], 'no rule points at a gone spec');
    assert.deepEqual(cat.products[0].required, []);
    const pay = optimistic.payloadWithGuide(payload, 'pi_cotton_sieve_cleaner', payload.guide.pi_cotton_sieve_cleaner[0], 'remove');
    assert.equal(pay.guide.pi_cotton_sieve_cleaner.length, 0);
    assert.equal(pay.products[0].guideCount, 0);
  });

  it('body → row keeps type, enum, bounds, default and the stored bounds rules', () => {
    const row = optimistic.mergeGuideRow(
      { ...thickness, condition: [{ whenKey: 'ply_variant', whenValue: '4_ply', key: 'thickness_mm', min: 2 }] },
      { question: 'Thickness (mm)', enum: ['2', '4'], default: 2, isRequired: true },
    );
    assert.equal(row.question, 'Thickness (mm)');
    assert.equal(row.enumJson, '["2","4"]');
    assert.equal(row.defaultValue, '2');
    assert.equal(row.isRequired, true);
    const cond = row.condition;
    assert.equal(cond[0].min, 2, 'numeric bounds survive a rule edit');
  });

  it('reorder rewrites the catalogue prop order', () => {
    const twoRows = [thickness, { ...payload.guide.pi_cotton_sieve_cleaner[0], sortOrder: 1 }];
    const pay = { ...payload, guide: { pi_cotton_sieve_cleaner: twoRows } };
    const cat = optimistic.catalogWithGuide(catalog, 'pi_cotton_sieve_cleaner', thickness);
    const out = optimistic.withGuideOrder(cat, pay, 'pi_cotton_sieve_cleaner', ['kg_2', 'kg_1']);
    assert.deepEqual(Object.keys(out.cat.products[0].props), ['thickness_mm', 'ply_variant']);
    assert.equal(out.payload.guide.pi_cotton_sieve_cleaner[0].attrKey, 'thickness_mm');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2026-12-15: local-first catalogue. The Products tab must work off the browser
// snapshot (no server round trip to browse/search), and a broken/oversized
// cache must behave exactly like "no cache".
// ─────────────────────────────────────────────────────────────────────────────
const plCache = await import(
  pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'product-line', 'cache.ts'), { alias: { '@': FRONTEND_SRC } })).href
);

describe('local-first catalogue — the browser is the read path', () => {
  it('is SSR-safe: no window means no cache, and never a throw', () => {
    assert.equal(typeof window, 'undefined', 'guard runs in node');
    assert.equal(plCache.readCatalogueSnapshot(), null);
    plCache.writeCatalogueSnapshot({ categories: [], products: [] }, { products: [], guide: {}, vendors: [], rateTotal: 0 });
    assert.equal(plCache.readCatalogueSnapshot(), null);
    plCache.clearCatalogueSnapshot();
  });

  it('search runs over the in-browser product (label, key, category, alias)', () => {
    const p = { label: 'Cotton Sieve Cleaner', key: 'cotton_sieve_cleaner', category: 'plansifter_accessories', aliases: ['resham ki jali'] };
    assert.equal(plCache.matchesProductQuery(p, ''), true);
    assert.equal(plCache.matchesProductQuery(p, 'sieve'), true);
    assert.equal(plCache.matchesProductQuery(p, 'cotton_sieve'), true);
    assert.equal(plCache.matchesProductQuery(p, 'plansifter'), true);
    assert.equal(plCache.matchesProductQuery(p, 'JALI'), true, 'aliases are case-insensitive');
    assert.equal(plCache.matchesProductQuery(p, 'roller mill'), false);
  });
});
