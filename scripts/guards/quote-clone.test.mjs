// Guard: clone an active/sent quote → NEW draft with prefilled client details
// and product requirements (prices kept editable), original untouched, draft
// sent only once every line is priced. Also pins the Edit Details save UX.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleWorkerToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const m = await import(pathToFileURL(await bundleWorkerToFile([
  ['createFromEnquiry, patchQuote, transitionQuote, quoteDetail', 'modules/core-quote/service.ts'],
  ['cloneQuote', 'modules/core-quote/clone.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');

const enquiry = {
  id: 'e1', clientCompany: 'Acme Mills', contactName: 'Asha', contactEmail: 'a@x.com', contactPhone: '999',
  organizationId: '676267428', location: 'Indore', updatedAt: '2026-12-28T05:00:00.000Z', rateStatus: 'finalized',
  items: [{ name: 'Belt', qty: '2', spec: 'SS 304', finalRate: 100, finalDiscountPercent: 5, selectedVendor: 'V', rates: [{ vendor: 'V', rate: 80 }] }],
};
const lines = [
  { name: 'Belt', description: 'SS 304', qty: 2, unit: 'pc', rate: 100, discountPct: 5, gstPct: 18, rateSource: 'management', media: [{ type: 'image', url: '/x.png' }] },
  { kind: 'section', name: 'Supply Items' },
  { name: 'Roller', description: 'Rubber', qty: 1, unit: 'pc', rate: 50, discountPct: 0, gstPct: 18, rateSource: 'management' },
];
let sql, db;
const TABLES = ['core_quote', 'core_quote_item', 'core_quote_comment', 'core_quote_so_link', 'core_log',
  'CrmSalesOrder', 'CrmSoItem', 'CrmOrderAction', 'Enquiry', 'EnquiryThread', 'Setting', 'core_customer',
  'ClientLink', 'SalesRegion', 'SalesOrganization', 'Estimate', 'core_quote_attachment', 'SoAttachment'];

beforeEach(() => {
  ({ sql, db } = sqliteD1(TABLES));
  m.initD1({ DB: db });
  insertRow(sql, 'Enquiry', { id: 'e1', enquiryNumber: 'E1', rateStatus: 'finalized', createdAt: enquiry.updatedAt, updatedAt: enquiry.updatedAt });
});

describe('cloneQuote backend', () => {
  it('creates a NEW draft with client + requirements + prices; original stays sent', async () => {
    const src = await m.createFromEnquiry(db, enquiry, { items: lines, clientName: 'Acme Mills', contactName: 'Asha', billingAddress: 'B-1', notes: 'old note', terms: 'old terms' }, 'Agent', { rateStatus: 'sent' });
    const clone = await m.cloneQuote(db, src.id, 'Cloner');
    assert.notEqual(clone.id, src.id);
    assert.match(clone.quoteNo, /^EST-\d{8}$/);
    assert.notEqual(clone.quoteNo, src.quoteNo);
    assert.equal(clone.status, 'draft');
    assert.equal(clone.enquiryId, '', 'clone must not hijack the original enquiry live-quote guard');
    assert.equal(clone.clientName, 'Acme Mills');
    assert.equal(clone.contactName, 'Asha');
    assert.equal(clone.contactPhone, '999');
    assert.equal(clone.billingAddress, 'B-1');
    assert.equal(clone.notes, 'old note');
    assert.equal(clone.terms, 'old terms');
    assert.equal(clone.issuedAt, '');
    assert.equal(clone.sentAt, '');
    const d = await m.quoteDetail(db, clone.id);
    assert.equal(d.items.length, 3);
    assert.equal(d.items[0].name, 'Belt');
    assert.equal(d.items[0].rate, 100, 'current price is the editable default');
    assert.equal(d.items[0].discountPct, 5);
    assert.equal(d.items[0].description, 'SS 304');
    assert.equal(d.items[0].media[0].url, '/x.png');
    assert.equal(d.items[1].kind, 'section');
    assert.equal(d.items[2].rate, 50);
    // Original stays sent and untouched.
    const orig = await m.quoteDetail(db, src.id);
    assert.equal(orig.quote.status, 'sent');
    assert.equal(orig.quote.quoteNo, src.quoteNo);
    assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM core_log WHERE eventType = 'quote.created'").get().n, 2);
    assert.ok(sql.prepare("SELECT note FROM core_log WHERE entityId = ?").get(clone.id).note?.includes('Cloned from'));
  });

  it('draft clone sends in one step only after every line has a positive price', async () => {
    const src = await m.createFromEnquiry(db, enquiry, { items: lines }, 'Agent', { rateStatus: 'sent' });
    const clone = await m.cloneQuote(db, src.id, 'Cloner');
    const zero = lines.map((l) => (l.name === 'Roller' ? { ...l, rate: 0 } : l));
    await m.patchQuote(db, clone.id, { items: zero }, 'Cloner');
    await assert.rejects(m.transitionQuote(db, clone.id, 'send', 'Cloner'), (e) => e.status === 400 && /need a price/.test(e.message));
    await m.patchQuote(db, clone.id, { items: lines }, 'Cloner');
    const sent = await m.transitionQuote(db, clone.id, 'send', 'Cloner');
    assert.equal(sent.quote.status, 'sent');
    assert.ok(sent.quote.sentAt);
    assert.ok(sql.prepare("SELECT COUNT(*) AS n FROM core_log WHERE eventType = 'quote.sent'").get().n > 0);
  });

  it('clone route + pure transition are wired', () => {
    assert.match(be('worker', 'routes', 'core-quotes.ts'), /app\.post\('\/api\/core-quotes\/:id\/clone'/);
    assert.match(be('modules', 'core-quote', 'pure.ts'), /send: \['issued', 'draft'\]/);
  });
});

describe('clone + Edit Details frontend', () => {
  it('Clone lives ONLY in the drawer next to Declined, behind a confirmation; cards have no Clone', () => {
    const board = fe('components', 'core-quote', 'QuotationBoard.tsx');
    assert.doesNotMatch(board, /handleClone/);
    assert.doesNotMatch(board, /cloneQuote\(id\)/);
    assert.doesNotMatch(board, /onClone=/);
    assert.match(board, /onCloned=/);
    assert.match(board, /setTab\("draft"\)/);
    assert.match(board, /list\.refresh\(\)/);
    const table = fe('components', 'core-quote', 'QuotationTable.tsx');
    assert.doesNotMatch(table, /onClone/);
    assert.doesNotMatch(table, /Cloning…|>Clone</);
    const drawer = fe('components', 'core-quote', 'QuotationDrawer.tsx');
    assert.match(drawer, /initialPane\?: Pane/);
    assert.match(drawer, /setConfirm\("clone"\)/);
    assert.match(drawer, /confirm === "clone"/);
    assert.match(drawer, /Clone as draft/);
    assert.match(drawer, /setPane\("items"\)/);
    assert.match(drawer, /Send quotation/);
    // Clone button sits immediately before Declined in the action row.
    const cloneIdx = drawer.indexOf('setConfirm("clone")');
    const declineIdx = drawer.indexOf('setConfirm("decline")');
    assert.ok(cloneIdx > 0 && declineIdx > cloneIdx, 'Clone button must be next to Declined');
  });

  it('save confirmation sits below the Save details button and saving returns to Document tab', () => {
    const details = fe('components', 'core-quote', 'QuoteEditDetails.tsx');
    const saveIdx = details.indexOf('Save details');
    const statusIdx = details.indexOf('role="status"');
    assert.ok(saveIdx > 0 && statusIdx > saveIdx, 'confirmation must render after the Save details button');
    assert.match(details, /setStatus\(\{ tone: "ok", text: "Details saved\." \}\)/);
    assert.match(details, /onSaved\?\.\(\)/);
    const drawer = fe('components', 'core-quote', 'QuotationDrawer.tsx');
    assert.match(drawer, /onSaved=\{\(\) => setPane\("document"\)\}/);
    assert.doesNotMatch(drawer, /run\(\(\) => q\.saveHeader\(patch\), "Details saved\."\)/);
    // Draft banner explains the sent stage clearly.
    assert.match(details, /Send quotation/);
  });

  it('returning from Edit Details to Document resets the drawer scroll to the top', () => {
    const drawerUi = fe('components', 'ui', 'Drawer.tsx');
    assert.match(drawerUi, /scrollTopKey\?: string \| number/);
    assert.match(drawerUi, /el\.scrollTop = 0/);
    const drawer = fe('components', 'core-quote', 'QuotationDrawer.tsx');
    assert.match(drawer, /scrollTopKey=\{`\$\{currentId\}:\$\{pane\}`\}/);
  });

  it('quote save paints locally first (optimistic) and rolls back on failure', () => {
    const hook = fe('core-quote', 'useQuote.ts');
    const save = hook.slice(hook.indexOf('const save = useCallback'), hook.indexOf('const act = useCallback'));
    assert.ok(save.indexOf('setData') < save.indexOf('await saveQuote'), 'local patch must paint before the request');
    assert.match(save, /catch \(e\)[\s\S]*setData\(before\)/);
    assert.match(hook, /withHeaderPatch/);
  });
});
