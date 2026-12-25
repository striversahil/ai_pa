// enquiry-item-spec-integrity.test.mjs — Guard: item name vs specification
// detail stays intact through AI intake, procurement redaction and saves.
//
// Founder report 2026-12-19 (Enquiry No 1 - 19 DEC TL): size/dimensions were
// landing outside their intended place, and specification details appeared
// briefly then vanished. Two root causes:
//   1. intake merged dims+spec into spec correctly, but a heuristic swapped
//      `name` to the full client line (size in the item name) and the router
//      itself sometimes dropped dims/spec;
//   2. the procurement AI-redaction rewrite replaced item name/qty/spec with
//      model output (missing qty/spec -> blank), and procurement-surface saves
//      were not identity-restricted, so they persisted the loss.
//
// Invariants:
//   - size/dims ALWAYS live in specification detail, never the item name;
//   - redaction never rewrites item identity fields;
//   - procurement-surface saves keep stored name/qty/spec/verbatim.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/enquiry-item-spec-integrity.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const { composeSplitItem } = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'vision-intake-parts', 'pure.ts')));
const { normalizeItemWrites } = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');

describe('intake: dimensions go into specification, name stays product-only', () => {
  it('merges dims + spec into specification and keeps the short name', () => {
    const out = composeSplitItem({
      verbatim: 'Black rubber belt width - 10 inch thickness - 4 ply / 10 mm length - 115 meter',
      name: 'Black rubber belt',
      qty: '',
      dims: 'width - 10 inch; thickness - 4 ply / 10 mm; length - 115 meter',
      spec: '',
    });
    assert.equal(out.name, 'Black rubber belt');
    assert.equal(out.qty, '');
    assert.match(out.spec, /width - 10 inch/);
    assert.match(out.spec, /thickness - 4 ply \/ 10 mm/);
    assert.match(out.spec, /length - 115 meter/);
    assert.equal(out.verbatim, 'Black rubber belt width - 10 inch thickness - 4 ply / 10 mm length - 115 meter');
  });

  it('joins dims and spec with a separator (never drops one)', () => {
    const out = composeSplitItem({
      verbatim: 'Milling Fabrics 58 GG 300 width 115 cm',
      name: 'Milling Fabrics',
      qty: '',
      dims: '58 GG - 300 Width 115 cm',
      spec: 'SEFAR NYTAL / Nylon Mesh',
    });
    assert.equal(out.name, 'Milling Fabrics');
    assert.match(out.spec, /^58 GG - 300 Width 115 cm \| SEFAR NYTAL \/ Nylon Mesh$/);
  });

  it('recovers detail left only in verbatim when the router omitted dims/spec', () => {
    const out = composeSplitItem({
      verbatim: 'Roller Mill Brush Peacock 2" x 40 Inches - 12pc',
      name: 'Roller Mill Brush Peacock',
      qty: '12pc',
      dims: '',
      spec: '',
    });
    assert.equal(out.name, 'Roller Mill Brush Peacock');
    assert.match(out.spec, /2" x 40 Inches/);
  });

  it('recovers a dropped grade/identity token from verbatim into specification', () => {
    const out = composeSplitItem({
      verbatim: '26 GG - 2.2 meter',
      name: 'GG',
      qty: '',
      dims: '',
      spec: '2.2 Meter',
    });
    assert.equal(out.name, 'GG');
    assert.match(out.spec, /26 GG/);
    assert.match(out.spec, /2\.2 Meter/);
  });

  it('router prompt preserves client wording, headings/variants and full grade codes', () => {
    const src = readBe('modules/enquiries/vision-intake-parts/pure.ts');
    assert.match(src, /"name" keeps the client's own product wording/i);
    assert.match(src, /ALL sizes\/dimensions and measurements go into "dims"/i);
    assert.match(src, /a dimension like "length - 115 meter".*is a dimension \(dims\), NOT qty/i);
    assert.match(src, /GROUP HEADINGS \+ VARIANTS/);
    assert.match(src, /NEVER emit a bare "GG"\/"XXX"/);
    assert.match(src, /keep the FULL code/);
    assert.match(src, /a long list must return EVERY line/i);
  });
});

describe('redaction: item identity is never AI-rewritten', () => {
  it('extraction no longer asks for redactedItems', () => {
    const src = readBe('modules/enquiries/extract.ts');
    assert.ok(!src.includes('redactedItems'), 'redactedItems rewrite must stay removed');
    assert.ok(!src.includes('"items": [{"name"'), 'extraction must not split/rewrite items');
  });

  it('procurement view serves stored item fields as-is', () => {
    const src = readBe('modules/enquiries/redaction.ts');
    assert.ok(!src.includes('entry?.items'), 'cached item rewrite must never override stored items');
    assert.ok(!src.includes('cached.name'), 'cached item name must never be served');
    assert.ok(src.includes("served.name = String(it?.name ?? '')"), 'stored item name must be served');
    assert.ok(src.includes("served.spec = String(it?.spec ?? '')"), 'stored item spec must be served');
  });
});

describe('procurement-surface saves pin item identity', () => {
  const stored = [{
    name: 'Black rubber belt',
    qty: '',
    spec: 'width - 10 inch; thickness - 4 ply / 10 mm; length - 115 meter',
    verbatim: 'Black rubber belt width - 10 inch thickness - 4 ply / 10 mm length - 115 meter',
    rates: [],
    loops: [],
  }];

  it('a stale/redacted procurement payload cannot blank spec, qty or verbatim', () => {
    const incoming = [{
      name: 'Milling Fabrics',
      qty: '',
      spec: '',
      rates: [{ vendor: 'V', rate: 490, size: 'per mtr' }],
      rateAvailable: true,
      rateAvailableNote: 'Refer to price list',
    }];
    const out = normalizeItemWrites(incoming, {
      storedItems: stored,
      privileged: false,
      restricted: false,
      actingProcurement: true,
      surface: 'procurement',
    })[0];
    assert.equal(out.name, stored[0].name);
    assert.equal(out.qty, stored[0].qty);
    assert.equal(out.spec, stored[0].spec);
    assert.equal(out.verbatim, stored[0].verbatim);
    assert.equal(out.rates.length, 1, 'the vendor rate still saves');
    assert.equal(out.rateAvailableNote, 'Refer to price list');
  });

  it('sales/management can still correct a specification', () => {
    const incoming = [{ ...stored[0], spec: 'width - 10 inch; corrected spec' }];
    const out = normalizeItemWrites(incoming, {
      storedItems: stored,
      privileged: false,
      restricted: false,
      actingProcurement: false,
      surface: 'sales',
    })[0];
    assert.equal(out.spec, 'width - 10 inch; corrected spec');
  });
});
