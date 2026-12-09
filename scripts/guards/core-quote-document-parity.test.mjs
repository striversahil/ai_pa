// core-quote-document-parity.test.mjs — quotation money math (2026-12-09).
//
// BE modules/core-quote/pure.ts stores every line's gstAmount/amount; the FE
// editor (core-quote/document.ts) recomputes the same numbers live and the
// PDF/HTML document prints the stored lines. They must agree to the paisa in
// both GST modes, the document totals must equal the BE header totals, and the
// document must print the sales head's template (labels, terms) — never a
// per-agent variant.
//
// Run: node --test scripts/guards/core-quote-document-parity.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'pure.ts'))).href);
const fe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'document.ts'), { alias: { '@': FRONTEND_SRC } })).href);

const CASES = [
  { qty: 4, rate: 1200, gstPct: 18 },
  { qty: 3, rate: 333.33, gstPct: 18 },
  { qty: 2.5, rate: 99.99, gstPct: 12 },
  { qty: 1, rate: 0, gstPct: 5 },
  { qty: 7, rate: 14.285, gstPct: 28 },
  { qty: 1, rate: 1000, gstPct: 0 },
  { qty: 1, rate: 100, gstPct: 150 },
  { qty: 1, rate: 100, gstPct: -5 },
];

describe('line + totals parity', () => {
  for (const mode of ['exclusive', 'inclusive']) {
    it(`computeLine ${mode}`, () => {
      for (const c of CASES) assert.deepEqual(fe.computeLine(c, mode), be.computeLine(c, mode), `${mode} ${JSON.stringify(c)}`);
    });
    it(`computeTotals ${mode}`, () => {
      const lines = CASES.map((c) => ({ ...c, ...be.computeLine(c, mode) }));
      assert.deepEqual(fe.computeTotals(lines), be.computeTotals(lines));
      const t = be.computeTotals(lines);
      assert.equal(be.round2(t.subTotal + t.gstTotal), t.total, 'sub + gst = total');
    });
  }
  it('exclusive adds GST on top; inclusive carves it out', () => {
    assert.deepEqual(be.computeLine({ qty: 1, rate: 100, gstPct: 18 }, 'exclusive'), { gstAmount: 18, amount: 118 });
    assert.deepEqual(be.computeLine({ qty: 1, rate: 118, gstPct: 18 }, 'inclusive'), { gstAmount: 18, amount: 118 });
  });
});

describe('document', () => {
  const tpl = be.normalizeTemplate({ ...be.DEFAULT_TEMPLATE, columnLabels: { ...be.DEFAULT_LABELS, rate: 'Unit price' }, terms: 'Ex-works\n\n Payment 100% advance ' });
  const items = be.normalizeItems([{ name: 'Roller', qty: 4, rate: 1200, gstPct: 18 }, { name: 'Belt', qty: 2, rate: 99.99, gstPct: 12 }], tpl.defaultGstPct, tpl.gstMode);
  const quote = { quoteNo: 'QTN-20261209-01', createdAt: '2026-12-09T05:00:00Z', issuedAt: '', clientName: 'Acme Mills', contactName: 'Ravi', contactPhone: '', contactEmail: '', shipAddress: '', createdBy: 'Agent' };
  const doc = fe.buildQuoteDocument(quote, items, tpl);

  it('totals equal the BE header totals', () => {
    const t = be.computeTotals(items);
    assert.equal(doc.total, t.total);
    assert.equal(doc.gstTotal, t.gstTotal);
    assert.equal(doc.subTotal, t.subTotal);
  });
  it('prints the template labels, terms and the six columns', () => {
    assert.equal(doc.columns.rate, 'Unit price');
    assert.deepEqual(Object.keys(doc.columns).sort(), ['amount', 'gst', 'name', 'no', 'qty', 'rate']);
    assert.deepEqual(doc.terms, ['Ex-works', 'Payment 100% advance']);
    assert.equal(doc.slabs.length, 2);
  });
  it('the editor and PDF read only the shared template (no per-agent template)', () => {
    const editor = readFileSync(join(FRONTEND_SRC, 'components', 'core-quote', 'QuoteItemEditor.tsx'), 'utf8');
    assert.doesNotMatch(editor, /saveTemplate/);
    const admin = readFileSync(join(BACKEND_DIR, 'src', 'worker', 'routes', 'core-quotes-admin.ts'), 'utf8');
    assert.match(admin, /put\('\/api\/core-quotes\/template'[\s\S]{0,120}managerOr403/);
    assert.match(readFileSync(join(BACKEND_DIR, 'src', 'worker', 'routes', 'core-quote-access.ts'), 'utf8'), /requireSalesManager/);
  });
});
