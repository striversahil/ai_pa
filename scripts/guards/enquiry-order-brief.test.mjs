// enquiry-order-brief.test.mjs — Guard: the ORDER BRIEF reaches EVERY viewer.
//
// Founder report (2026-12-02): "note for sales or spec differ is invisible to
// other than root user". The two texts for the order — a differing spec
// ("order this spec") and management note ("note from management") — are
// written by procurement/management on a quote that is often NOT decided and
// NOT shared, so a sales payload strips the vendor name and the client
// normalizer drops the row. Root sees the vendor names, keeps the row and saw
// the brief; every other login saw nothing.
//
// The fix is a per-item projection: `scopes.ts#pickOrderBriefRate` puts the
// text on the item (`orderBrief`), the sales payload always carries it, and
// the FE renderer (enquiry/brief.ts, used by SpecificationsSection) paints it
// for every desk. Product rule: the ORDER BRIEF is an instruction, never a
// vendor secret — only its TEXT travels, never a vendor/rate/markup.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/enquiry-order-brief.test.mjs`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const { stripMarginFields, pickOrderBriefRate } = await import(
  bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'scopes.ts')),
);
const { toEnquiry } = await import(
  bundleToFile(join(FRONTEND_SRC, 'enquiry', 'normalize.ts'), { alias: { '@': FRONTEND_SRC } }),
);
const { orderBriefFor } = await import(
  bundleToFile(join(FRONTEND_SRC, 'enquiry', 'brief.ts'), { alias: { '@': FRONTEND_SRC } }),
);
const { normalizeItemWrites } = await import(
  bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')),
);

const VENDORS = ['Girnar rubber pvt ltd', 'Namrata Rubber'];

// The live shape behind the report: one item, TWO quotes, nothing decided,
// nothing shared — management typed the order note and the differing spec
// while procurement was still collecting quotes.
const undecided = () => ({
  items: [{
    name: 'Milling fabric 600 mm',
    qty: '10 MTR',
    rates: [
      { vendor: 'Girnar rubber pvt ltd', rate: 2130, discountPercent: 5, description: 'Raj Engineers', salesNote: 'samarth sir', sharedWithSales: false },
      { vendor: 'Namrata Rubber', rate: 2370, specSame: false, specDiff: '600 mm 6ply 15 mm', salesNote: '175 mm 7 inch - 10 mm - 1 week' },
    ],
  }],
});

// The decided shape: the decision lives on the management-only fields.
const decided = () => ({
  items: [{
    name: 'Milling fabric 600 mm',
    selectedVendor: 'Girnar rubber pvt ltd',
    selectedRateIdx: 0,
    markup: 400,
    finalRate: 2530,
    rates: [
      { vendor: 'Girnar rubber pvt ltd', rate: 2130, salesNote: 'samarth sir', sharedWithSales: true, specSame: false, specDiff: '600 mm 5ply 14 mm' },
      { vendor: 'Namrata Rubber', rate: 2370 },
    ],
  }],
});

describe('order brief: the server projects it per item', () => {
  it('an undecided, unshared note still produces a brief', () => {
    assert.deepEqual(pickOrderBriefRate(undecided().items[0]), { salesNote: 'samarth sir' });
  });

  it('the decided quote supplies BOTH texts (note + differing spec)', () => {
    assert.deepEqual(pickOrderBriefRate(decided().items[0]), {
      salesNote: 'samarth sir',
      specDiff: '600 mm 5ply 14 mm',
    });
  });

  it('never mixes two rows: a note from one quote, a diff from another', () => {
    const oneRow = { rates: [{ vendor: 'A', rate: 1, salesNote: 'note A' }, { vendor: 'B', rate: 2, specSame: false, specDiff: 'diff B' }] };
    assert.deepEqual(pickOrderBriefRate(oneRow), { salesNote: 'note A' });
  });

  it('no text, no brief — an empty item stays silent', () => {
    assert.strictEqual(pickOrderBriefRate({ rates: [{ vendor: 'A', rate: 1 }] }), undefined);
    assert.strictEqual(pickOrderBriefRate({}), undefined);
  });
});

describe('order brief: it survives the SALES payload (non-root)', () => {
  it('an undecided item reaches sales WITH the note and no vendor string', () => {
    const out = stripMarginFields(undecided(), { hideRequests: true });
    const s = JSON.stringify(out);
    for (const v of VENDORS) assert.ok(!s.includes(v), `sales payload leaks ${v}`);
    assert.deepEqual(out.items[0].orderBrief, { salesNote: 'samarth sir' });
  });

  it('normalization keeps the brief even though every quote row is dropped', () => {
    const payload = stripMarginFields(undecided(), { hideRequests: true });
    const it = toEnquiry(payload).items[0];
    assert.strictEqual(it.rates.length, 0, 'unshared quotes must stay invisible to sales');
    assert.deepEqual(orderBriefFor(it), { spec: '', note: 'samarth sir' });
  });

  it('a decided row still keeps its decided quote and the brief', () => {
    const it = toEnquiry(stripMarginFields(decided(), { hideRequests: true })).items[0];
    assert.strictEqual(it.rates.length, 1);
    assert.strictEqual(it.selectedVendor, undefined, 'vendor name must stay gone');
    assert.strictEqual(it.markup, undefined);
    assert.deepEqual(orderBriefFor(it), { spec: '600 mm 5ply 14 mm', note: 'samarth sir' });
  });
});

describe('order brief: management/procurement keep full rows (fallback ladder)', () => {
  it('the renderer resolves the brief from the rows when no projection exists', () => {
    const it = toEnquiry(undecided()).items[0];
    assert.deepEqual(orderBriefFor(it), { spec: '', note: 'samarth sir' });
  });

  it('the management payload carries the projection too', () => {
    const out = stripMarginFields(decided(), {});
    assert.strictEqual(out.items[0].rates[0].vendor, 'Girnar rubber pvt ltd');
    assert.deepEqual(out.items[0].orderBrief, { salesNote: 'samarth sir', specDiff: '600 mm 5ply 14 mm' });
  });
});

describe('order brief: never stored, never guessed', () => {
  it('an echoed orderBrief is dropped before the item is written', () => {
    const echo = [{ name: 'x', orderBrief: { salesNote: 'stale' }, rates: [{ vendor: 'A Corp', rate: 100 }] }];
    const out = normalizeItemWrites(echo, { storedItems: [], privileged: true, restricted: false, actingProcurement: false });
    assert.strictEqual(out[0].orderBrief, undefined, 'projection must be derived on read, never stored');
  });

  it('the two resolvers agree (BE mirror <-> FE renderer)', () => {
    const cases = [undecided(), decided()].map((e) => e.items[0]);
    for (const item of cases) {
      const be = pickOrderBriefRate(item) ?? {};
      assert.deepEqual(orderBriefFor(item), { spec: be.specDiff ?? '', note: be.salesNote ?? '' });
    }
  });
});

describe('order brief: the sales surface is not gated on mode', () => {
  it('SpecificationsSection renders the brief through the shared resolver', () => {
    const src = readFileSync(join(FRONTEND_SRC, 'components', 'SpecificationsSection.tsx'), 'utf8');
    assert.ok(src.includes('orderBriefFor'), 'brief must go through enquiry/brief.ts');
    assert.ok(!/mode === "none" && !it\.rateAvailable/.test(src), 'the brief must paint on every desk, not sales only');
  });
});
