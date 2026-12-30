// quote-return-review.test.mjs — Create, Return-to-Quote-Stage review and Edit
// Details share one full quotation editor; returning saves the reviewed quote
// before clearing the revision; new enquiry lines append without duplicating.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const review = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote/review.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const pure = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/core-quote/pure.ts'))).href);
const svc = await import(pathToFileURL(await bundleWorkerToFile([
  ['createFromEnquiry, quoteDetail', 'modules/core-quote/service.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);

const line = (name, itemIndex, rate, extra = {}) => ({
  no: 1, itemIndex, kind: 'item', name, description: '', media: [], qty: 1, unit: 'pcs',
  rate, discountPct: 0, gstPct: 18, gstAmount: rate * 0.18, amount: rate * 1.18, rateSource: 'management', ...extra,
});

describe('quotation review merge', () => {
  it('appends only missing enquiry lines and keeps existing quote values', () => {
    const section = line('Supply', -1, 0, { kind: 'section', qty: 0, gstPct: 0, gstAmount: 0, amount: 0 });
    const existing = [section, line('Belt', 0, 120), line('Manual extra', -1, 50, { rateSource: 'manual' })];
    const incoming = [line('Belt', 0, 100), line('Roller', 1, 250), line('Newest', 2, 80)];
    const merged = review.reconcileQuoteItems(existing, incoming);
    assert.equal(merged.added, 2);
    assert.equal(merged.changed, 1);
    assert.equal(merged.items.length, 5);
    assert.equal(merged.items[1].rate, 120, 'the existing custom rate is not overwritten');
    assert.deepEqual(merged.items.slice(-2).map((it) => it.name), ['Roller', 'Newest']);
    assert.equal(merged.items.find((it) => it.name === 'Roller').rate, 250);
  });

  it('links a legacy quote line by a unique name instead of appending a duplicate', () => {
    const existing = [line('Belt', -1, 120)];
    const merged = review.reconcileQuoteItems(existing, [line('  belt ', 0, 100), line('Roller', 1, 250)]);
    assert.equal(merged.added, 1);
    assert.equal(merged.items.length, 2);
    assert.equal(merged.items[0].itemIndex, 0);
    assert.equal(merged.items[0].rate, 120);
    assert.ok(merged.existingIndexes.has(0));
  });

  it('re-running after save does not duplicate appended lines', () => {
    const merged = review.reconcileQuoteItems([line('Belt', 0, 120)], [line('Belt', 0, 100), line('Roller', 1, 250)]);
    const again = review.reconcileQuoteItems(merged.items, [line('Belt', 0, 100), line('Roller', 1, 250)]);
    assert.equal(again.added, 0);
    assert.equal(again.items.length, 2);
  });

  it('applying latest values touches pre-existing lines only, not newly appended or edited ones', () => {
    const merged = review.reconcileQuoteItems([line('Belt', 0, 120)], [line('Belt', 0, 100), line('Roller', 1, 250)]);
    merged.items[1] = { ...merged.items[1], rate: 260 };
    const next = review.applyIncomingQuoteChanges(merged.items, [line('Belt', 0, 100), line('Roller', 1, 250)], new Set([0]));
    assert.equal(next[0].rate, 100);
    assert.equal(next[1].rate, 260);
  });
});

describe('create accepts all four quotation sections', () => {
  const TABLES = ['core_quote', 'core_quote_item', 'core_quote_comment', 'core_quote_so_link', 'core_log',
    'core_quote_attachment', 'Setting', 'Enquiry', 'core_customer', 'ClientLink', 'SalesRegion',
    'SalesOrganization', 'Estimate', 'QuoteAnalysis', 'CrmSalesOrder', 'CrmSoItem', 'CrmOrderAction',
    'SoAttachment', 'EnquiryThread'];
  it('stores header, charges, notes/terms and totals with the same money rule', async () => {
    const { sql, db } = sqliteD1(TABLES);
    svc.initD1({ DB: db });
    insertRow(sql, 'Enquiry', {
      id: 'e1', enquiryNumber: 'E1', clientCompany: 'Old Name', rateStatus: 'finalized',
      createdAt: '2026-12-20T05:00:00.000Z', updatedAt: '2026-12-20T05:00:00.000Z',
    });
    const items = [line('Belt', 0, 100), line('Roller', 1, 50)];
    const q = await svc.createFromEnquiry(db, {
      id: 'e1', clientCompany: 'Old Name', contactName: 'A', organizationId: '676267428',
      updatedAt: '2026-12-20T05:00:00.000Z', rateStatus: 'finalized',
      items: [{ name: 'Belt', qty: '2', finalRate: 100 }, { name: 'Roller', qty: '1', finalRate: 50 }],
    }, {
      clientName: 'Buyer Pvt Ltd', contactName: 'Buyer', contactPhone: '9999999999', contactEmail: 'b@example.com',
      billingAddress: 'Bill address', shipAddress: 'Ship address', notes: 'Deliver in two lots', terms: 'GST extra',
      txDiscountMode: 'before_tax', txDiscountKind: 'amount', txDiscountValue: 10,
      shippingCharge: 20, shippingGstPct: 18, roundOff: 1, items,
    }, 'Agent', { rateStatus: 'sent' });
    const detail = await svc.quoteDetail(db, q.id);
    assert.equal(detail.quote.clientName, 'Buyer Pvt Ltd');
    assert.equal(detail.quote.billingAddress, 'Bill address');
    assert.equal(detail.quote.shipAddress, 'Ship address');
    assert.equal(detail.quote.notes, 'Deliver in two lots');
    assert.equal(detail.quote.terms, 'GST extra');
    assert.equal(detail.quote.txDiscountValue, 10);
    assert.equal(detail.quote.shippingCharge, 20);
    assert.equal(detail.quote.roundOff, 1);
    const expected = pure.computeTotals(detail.items, {
      txDiscountMode: 'before_tax', txDiscountKind: 'amount', txDiscountValue: 10,
      shippingCharge: 20, shippingGstPct: 18, roundOff: 1,
    });
    assert.equal(detail.quote.total, expected.total);
    assert.equal(detail.quote.subTotal, expected.subTotal);
    assert.equal(detail.quote.gstTotal, expected.gstTotal);
    sql.close();
  });
  it('rejects a non-numeric charge before creating anything', () => {
    assert.throws(() => pure.normalizeQuoteCharges({ shippingCharge: 'abc' }, {}), /must be a number/);
  });
});

describe('local quotation replaces the EST number gate', () => {
  it('return checks the live local quote; Sales mark-sent no longer needs EST when quoted', () => {
    const route = be('modules/enquiries/routes-parts/io.ts');
    assert.match(route, /const concludingRevision =/);
    assert.match(route, /liveQuoteForEnquiry\(id\)/);
    assert.match(route, /!localQuote && concludingRevision/);
    assert.match(route, /!localQuote && !String\(\(current as any\)\.estNumber/);
  });
});

describe('one shared editor across create, review and edit details', () => {
  it('all three use QuoteDraftEditor', () => {
    for (const file of ['CreateQuoteDrawer.tsx', 'QuoteReturnReviewDrawer.tsx', 'QuoteEditDetails.tsx']) {
      assert.match(fe('components', 'core-quote', file), /QuoteDraftEditor/, file);
    }
    const editor = fe('components', 'core-quote', 'QuoteDraftEditor.tsx');
    for (const section of ['Customer &amp; Addresses', 'Items &amp; Sections', 'QuoteChargesEditor', 'QuoteNotesTermsEditor']) {
      assert.ok(editor.includes(section), section);
    }
  });
  it('create sends the full draft; review saves and returns only on Save & Return', () => {
    const create = fe('components', 'core-quote', 'CreateQuoteDrawer.tsx');
    assert.match(create, /draftPayload\(editable\)/);
    assert.doesNotMatch(create, /createQuote\(enquiry\.id, items/);
    const drawer = fe('components', 'core-quote', 'QuoteReturnReviewDrawer.tsx');
    assert.match(drawer, /returnQuoteToStage\(detail\.quote\.id, draftPayload\(draft\)\)/);
    assert.match(drawer, /Save & Return to Quote Stage/);
    assert.match(drawer, /reconcileQuoteItems\(detail\.items, prefill\.items\)/);
    assert.match(fe('components', 'EnquiryDetail.tsx'), /QuoteReturnReviewDrawer/);
    assert.match(fe('components', 'ManagementReview.tsx'), /QuoteReturnReviewDrawer/);
  });
  it('the return endpoint saves the quote before concluding the revision', () => {
    const route = be('worker/routes/core-quotes.ts');
    const handler = route.slice(route.indexOf("return-to-quote"), route.indexOf("app.post('/api/core-quotes/:id/:action'"));
    assert.ok(handler.indexOf('patchQuote(') > 0 && handler.indexOf('patchQuote(') < handler.indexOf('enquiryUpdate('));
    assert.match(handler, /revisionIncomplete/);
    assert.match(handler, /concludeRevision: true/);
  });
});
