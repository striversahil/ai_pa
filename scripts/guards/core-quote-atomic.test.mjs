// core-quote-atomic — a quotation is created, edited, sent and accepted fully or
// not at all (2026-12-23). Every write is made to fail in turn, against SQLite.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const m = await import(pathToFileURL(await bundleWorkerToFile([
  ['createFromEnquiry, patchQuote, transitionQuote, quoteDetail', 'modules/core-quote/service.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);

const enquiry = {
  id: 'e1', clientCompany: 'Acme', contactName: 'A', organizationId: '676267428', updatedAt: '2026-12-20T05:00:00.000Z', rateStatus: 'finalized',
  items: [{ name: 'Belt', qty: '2', spec: '', finalRate: 100, selectedVendor: 'V', rates: [{ vendor: 'V', rate: 80 }] }],
};
const lines = [{ name: 'Belt', qty: 2, rate: 100, gstPct: 18 }, { name: 'Roller', qty: 1, rate: 50, gstPct: 18 }];
const dispatch = { note: 'call first', refNo: 'PO-1', category: 'transport', method: 'godown_delivery', remarks: 'LR at gate 2' };
let sql, db, hooks;
const n = (table) => sql.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;
const quote = () => sql.prepare('SELECT * FROM core_quote').get();
const TABLES = ['core_quote', 'core_quote_item', 'core_quote_comment', 'core_quote_so_link', 'core_log', 'CrmSalesOrder', 'CrmSoItem', 'CrmOrderAction'];
const snapshot = () => JSON.stringify([...TABLES, 'Enquiry'].map((t) => sql.prepare(`SELECT * FROM "${t}"`).all()));
const create = (items = lines) => m.createFromEnquiry(db, enquiry, { items }, 'Agent', { rateStatus: 'sent' });

beforeEach(() => {
  ({ sql, db, hooks } = sqliteD1([...TABLES, 'core_quote_attachment', 'SoAttachment', 'Enquiry', 'EnquiryThread', 'Setting', 'core_customer', 'ClientLink', 'SalesRegion', 'SalesOrganization', 'Estimate']));
  m.initD1({ DB: db });
  insertRow(sql, 'Enquiry', { id: 'e1', enquiryNumber: 'E1', rateStatus: 'finalized', createdAt: enquiry.updatedAt, updatedAt: enquiry.updatedAt });
});

/** Fail each write of `run` once; the data must be exactly as before every time. */
async function neverHalf(run, writes) {
  for (const w of writes) {
    const before = snapshot();
    hooks.failOn = w;
    await assert.rejects(run(), /injected failure/, String(w));
    hooks.failOn = null;
    assert.equal(snapshot(), before, `left half-written when ${w} failed`);
  }
}
const COMMENT = /INSERT INTO "?core_quote_comment/;
const ITEM = /INSERT INTO "?core_quote_item/;
const HEADER = /UPDATE "?core_quote"? /;
const LOG = /INTO core_log/;

describe('create', () => {
  it('fails whole, then succeeds with the enquiry marked sent', async () => {
    await neverHalf(create, [/INSERT INTO "?core_quote"? /, ITEM, COMMENT, LOG, /UPDATE Enquiry/]);
    await create();
    assert.equal(n('core_quote_item'), 2);
    assert.equal(sql.prepare(`SELECT rateStatus AS r FROM Enquiry`).get().r, 'sent');
  });
  it('two people quoting one enquiry at once make one quotation', async () => {
    const got = await Promise.allSettled([create(), create()]);
    assert.equal(got.filter((g) => g.status === 'fulfilled').length, 1);
    assert.equal(got.find((g) => g.status === 'rejected').reason.status, 409);
    assert.equal(n('core_quote'), 1);
  });
});

describe('edit and send', () => {
  it('a failed edit keeps the old lines and totals', async () => {
    const q = await create();
    await neverHalf(() => m.patchQuote(db, q.id, { items: [lines[0]] }, 'Agent'), [/DELETE FROM "?core_quote_item/, ITEM, HEADER, LOG]);
    const d = await m.patchQuote(db, q.id, { items: [lines[0]] }, 'Agent');
    assert.equal(d.items.length, 1);
    assert.equal(d.quote.total, 236);
  });
  it('a failed decline changes nothing', async () => {
    const q = await create();
    await neverHalf(() => m.transitionQuote(db, q.id, 'decline', 'Agent', 'price'), [HEADER, COMMENT, LOG]);
    await m.transitionQuote(db, q.id, 'decline', 'Agent', 'price');
    assert.equal(quote().status, 'declined');
  });
  it('an edit computed from an older version is refused', async () => {
    const q = await create();
    hooks.before = async (sqlText) => {
      if (!/quote-changed/.test(sqlText)) return;
      hooks.before = null;
      sql.prepare(`UPDATE core_quote SET notes = 'other', updatedAt = '2099-01-01T00:00:00.000Z'`).run();
    };
    await assert.rejects(m.patchQuote(db, q.id, { items: [lines[0]] }, 'Agent'), (e) => e.status === 409);
    assert.equal(n('core_quote_item'), 2);
    assert.equal(quote().notes, 'other');
  });
});

describe('accept', () => {
  const accept = (q) => m.transitionQuote(db, q.id, 'accept', 'Agent', '', dispatch);
  it('never leaves an order without an accepted quotation', async () => {
    const q = await create();
    await neverHalf(() => accept(q), [/INSERT INTO "?CrmSalesOrder/, /INSERT INTO "?CrmSoItem/, /INSERT INTO "?CrmOrderAction/, HEADER, COMMENT, LOG]);
    const r = await accept(q);
    assert.equal(quote().status, 'accepted');
    assert.equal(quote().soNumber, r.so.soNumber);
    assert.equal(n('CrmSalesOrder'), 1);
    assert.equal((await accept(q)).so.replay, true);
    assert.equal(n('CrmSalesOrder'), 1);
  });
  it('two people accepting at once make one order', async () => {
    const q = await create();
    await Promise.allSettled([accept(q), accept(q)]);
    assert.equal(n('CrmSalesOrder'), 1);
    assert.equal(quote().status, 'accepted');
  });
  it('heals an order whose quotation was never stamped, and a claim with no order', async () => {
    const q = await create();
    await accept(q);
    sql.prepare(`UPDATE core_quote SET status = 'sent', soId = '', soNumber = ''`).run();
    await accept(q);
    assert.equal(quote().status, 'accepted');
    assert.equal(n('CrmSalesOrder'), 1);

    sql.exec(`UPDATE core_quote SET status = 'sent'; DELETE FROM "CrmSalesOrder"; UPDATE core_quote_so_link SET createdAt = '2026-12-01T00:00:00.000Z'`);
    await accept(q);
    assert.equal(n('CrmSalesOrder'), 1);
    assert.equal(quote().status, 'accepted');
  });
});
