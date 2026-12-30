// quote-edit-details.test.mjs — Guard: quote Edit Details + packaging GST (2026-12-22).
//
// Pins the new money contract (transaction discount before/after tax, shipping
// with GST, round-off, section headers), the quote→SO charge hand-off, the
// quote attachment routes and the document rendering of round-off / GST split.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'pure.ts'))).href);
const fe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'document.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const accept = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'accept-rows.ts'))).href);
const route = readFileSync(join(BACKEND_DIR, 'src', 'worker', 'routes', 'core-quotes.ts'), 'utf8');
const attachmentRoute = readFileSync(join(BACKEND_DIR, 'src', 'worker', 'routes', 'core-quote-attachments.ts'), 'utf8');
const worker = readFileSync(join(BACKEND_DIR, 'src', 'worker.ts'), 'utf8');
const drawer = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuotationDrawer.tsx'), 'utf8');
const editor = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuoteItemEditor.tsx'), 'utf8');
const details = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuoteEditDetails.tsx'), 'utf8');
const render = readFileSync(join(FRONTEND_SRC, 'core-quote/render-parts.ts'), 'utf8');
const paginate = readFileSync(join(FRONTEND_SRC, 'core-quote/paginate.ts'), 'utf8');

const CASES = [
  { txDiscountMode: 'before_tax', txDiscountKind: 'pct', txDiscountValue: 10 },
  { txDiscountMode: 'after_tax', txDiscountKind: 'amount', txDiscountValue: 55.5 },
  { txDiscountMode: 'before_tax', txDiscountKind: 'amount', txDiscountValue: 200, shippingCharge: 150, shippingGstPct: 18, roundOff: -0.42 },
  { txDiscountMode: 'after_tax', txDiscountKind: 'pct', txDiscountValue: 5, shippingCharge: 99.5, shippingGstPct: 12, roundOff: 0.6 },
  {},
];

describe('charges money mirror', () => {
  const base = [
    { gstAmount: 180, amount: 1180 },
    { gstAmount: 24, amount: 224 },
  ];
  it('BE and FE computeTotals agree with charges', () => {
    for (const c of CASES) {
      assert.deepEqual(fe.computeTotals(base, c), be.computeTotals(base, c), JSON.stringify(c));
    }
  });
  it('before-tax discount reduces taxable base; after-tax hits total only', () => {
    const before = be.computeTotals(base, { txDiscountMode: 'before_tax', txDiscountKind: 'pct', txDiscountValue: 10 });
    const after = be.computeTotals(base, { txDiscountMode: 'after_tax', txDiscountKind: 'pct', txDiscountValue: 10 });
    assert.ok(before.gstTotal < 204);
    assert.equal(after.gstTotal, 204);
    assert.equal(before.total, after.total);
  });
});

describe('sections + accept hand-off + attachments', () => {
  it('section rows stay non-priced', () => {
    const items = be.normalizeItems([
      { kind: 'section', name: 'Goods' },
      { name: 'Roller', qty: 1, rate: 100, gstPct: 18 },
    ], 18, 'exclusive');
    assert.equal(items[0].kind, 'section');
    assert.equal(items[0].amount, 0);
    assert.equal(items[1].amount, 118);
  });
  it('accept copies charges on the order and carries sections as print rows', () => {
    const items = be.normalizeItems([{ kind: 'section', name: 'Goods' }, { name: 'Roller', qty: 1, rate: 100, gstPct: 18 }], 18, 'exclusive');
    const q = {
      id: 'q', quoteNo: 'EST-1', status: 'sent', clientName: 'A', currency: 'INR', region: 'R1',
      shipAddress: 'Indore', total: 118, org: 'O', gstPctDefault: 18,
      txDiscountMode: 'before_tax', txDiscountKind: 'pct', txDiscountValue: 5,
      shippingCharge: 50, shippingGstPct: 18, roundOff: -0.4, notes: 'note', terms: 'terms',
    };
    const r = accept.buildOrderRows(q, items, { id: 'so', soNumber: 'SO-1', org: 'O', day: '2026-12-22', now: '2026-12-22T00:00:00Z', actor: 'A' });
    // One PRICED line + the section header (print-only, mig 0272).
    assert.equal(r.lines.length, 2);
    assert.equal(r.lines[0].kind, 'section');
    assert.equal(r.lines[0].itemTotal, 0);
    assert.equal(r.lines[0].qty, 0);
    assert.equal(r.lines[1].kind, 'item');
    assert.equal(r.order.txDiscountMode, 'before_tax');
    assert.equal(r.order.shippingCharge, 50);
    assert.equal(r.order.shippingGstPct, 18);
    assert.equal(r.order.roundOff, -0.4);
    assert.equal(r.order.notes, 'note');
  });
  it('attachment routes exist and accept carries quote attachments', () => {
    assert.match(attachmentRoute, /app\.post\('\/api\/core-quotes\/:id\/attachments'/);
    assert.match(attachmentRoute, /app\.get\('\/api\/core-quotes\/files\/:id'/);
    assert.match(worker, /registerCoreQuoteAttachmentRoutes\(app\)/);
    const src = readFileSync(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'accept.ts'), 'utf8');
    assert.match(src, /listAttachments\(q\.id\)/);
    assert.match(src, /insertSql\('SoAttachment'/);
    assert.match(readFileSync(join(BACKEND_DIR, 'migrations', '0269_quote_edit_details_and_packaging_gst.sql'), 'utf8'), /core_quote_attachment/);
  });
});

describe('Edit Details UI + document', () => {
  it('renames the tab and exposes every editable section', () => {
    assert.match(drawer, /label: "Edit Details"/);
    assert.doesNotMatch(drawer, /Edit items/);
    assert.match(editor, /Add section/);
    const draftEditor = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuoteDraftEditor.tsx'), 'utf8');
    assert.match(details, /QuoteDraftEditor/);
    assert.match(draftEditor, /Billing address/);
    assert.match(draftEditor, /QuoteChargesEditor/);
    assert.match(draftEditor, /QuoteNotesTermsEditor/);
    assert.match(details, /Attachments \(carried to the Sales Order\)/);
    // The charges block itself is shared with the dispatch floor editor.
    const charges = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuoteChargesEditor.tsx'), 'utf8');
    assert.match(charges, /Packaging &amp; Forwarding GST %/);
    assert.match(charges, /Round off/);
  });
  it('prints round-off, notes/terms overrides and billing address', () => {
    assert.match(render, /Round off/);
    assert.match(render, /Transaction discount/);
    assert.match(render, /Packaging &amp; Forwarding GST @/);
    assert.match(render, /billingAddress/);
    assert.match(paginate, /notesOverride/);
    assert.match(paginate, /termsOverride/);
  });
  it('keeps the quote list multi-select aware', () => {
    const query = readFileSync(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'query.ts'), 'utf8');
    assert.match(query, /normalizeRegionFilter/);
    assert.match(query, /normalizeOrgFilter/);
    assert.ok(route.includes("c.req.query('region')"));
    assert.ok(route.includes("c.req.query('segment')"));
  });
});
