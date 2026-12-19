// core-quote-item-media.test.mjs — Guard: Lead Engine item attachments travel
// Lead Engine → Quote → Sales Order, and the quote editor can add/remove them.
//
// Run: node --test scripts/guards/core-quote-item-media.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const ROOT = join(BACKEND_DIR, 'src', 'modules');
const queues = await import(pathToFileURL(bundleToFile(join(ROOT, 'core-quote', 'queues.ts'))).href);
const pure = await import(pathToFileURL(bundleToFile(join(ROOT, 'core-quote', 'pure.ts'))).href);
const accept = await import(pathToFileURL(bundleToFile(join(ROOT, 'core-quote', 'accept-rows.ts'))).href);

const media = [
  { type: 'image', url: '/api/enquiries/files/enq/a.jpg', name: 'photo.jpg' },
  { type: 'pdf', url: '/api/enquiries/files/enq/b.pdf', name: 'drawing.pdf' },
];
const enquiryItems = [{ name: 'Roller', qty: '4 pcs', spec: 'Steel', finalRate: 1200, finalDiscountPercent: 0, media }];

describe('quote prefill + item normalisation keep media', () => {
  it('prefillItems carries the enquiry item media onto the quote line', () => {
    const [line] = queues.prefillItems(enquiryItems, 18);
    assert.deepEqual(line.media, media);
  });

  it('normalizeItems keeps media on create/edit and allows removing it', () => {
    const [withMedia] = pure.normalizeItems([{ name: 'Roller', qty: 4, rate: 1200, gstPct: 18, media }], 18, 'exclusive');
    assert.deepEqual(withMedia.media, media);
    const [without] = pure.normalizeItems([{ name: 'Roller', qty: 4, rate: 1200, gstPct: 18, media: [] }], 18, 'exclusive');
    assert.deepEqual(without.media, []);
  });

  it('quote.updated says when only attachments changed', () => {
    const before = pure.normalizeItems([{ name: 'Roller', qty: 4, rate: 1200, gstPct: 18, media }], 18, 'exclusive');
    const after = pure.normalizeItems([{ name: 'Roller', qty: 4, rate: 1200, gstPct: 18, media: [media[0]] }], 18, 'exclusive');
    assert.match(pure.describeItemChanges(before, after), /attachments changed/);
  });

  it('the quote store persists and reads mediaJson', () => {
    const store = readFileSync(join(ROOT, 'core-quote', 'store.ts'), 'utf8');
    assert.match(store, /mediaJson: JSON\.stringify\(it\.media/);
    assert.match(store, /media: parseItemMedia\(safeJsonParse\(r\.mediaJson/);
  });
});

describe('Accept copies item media onto the dispatch line', () => {
  it('buildOrderRows writes mediaJson for every quote line', () => {
    const quote = { id: 'q1', quoteNo: 'QTN-1', status: 'issued', clientName: 'Acme', currency: 'INR', region: 'R2', shipAddress: 'Indore', total: 5664, org: '676267428' };
    const items = pure.normalizeItems([{ name: 'Roller', qty: 4, rate: 1200, gstPct: 18, media }], 18, 'exclusive');
    const r = accept.buildOrderRows(quote, items, { id: 'so1', soNumber: 'SO-1', org: quote.org, day: '2026-12-19', now: '2026-12-19T06:00:00Z', actor: 'Agent' });
    assert.deepEqual(JSON.parse(r.lines[0].mediaJson), media);
  });

  it('the CRM item view exposes parsed media and the migration adds both columns', () => {
    const crmPure = readFileSync(join(ROOT, 'crm', 'store-parts', 'pure.ts'), 'utf8');
    assert.match(crmPure, /media: parseItemMedia\(safeJsonParse\(row\?\.mediaJson/);
    const mig = readFileSync(join(BACKEND_DIR, 'migrations', '0263_item_media_transfer.sql'), 'utf8');
    assert.match(mig, /ALTER TABLE core_quote_item ADD COLUMN mediaJson/);
    assert.match(mig, /ALTER TABLE "CrmSoItem" ADD COLUMN mediaJson/);
  });
});

describe('editor + stage UI', () => {
  it('QuoteItemEditor can add and remove attachments', () => {
    const editor = readFileSync(join(FRONTEND_SRC, 'components', 'core-quote', 'QuoteItemEditor.tsx'), 'utf8');
    assert.match(editor, /ItemMediaStrip media=\{it\.media\} onRemove=/);
    assert.match(editor, /filesToUploadedMedia/);
    assert.match(editor, /\+ Add attachment/);
    assert.match(editor, /media: \[\]/);
  });

  it('the quote view and dispatch panel render item attachments', () => {
    const drawer = readFileSync(join(FRONTEND_SRC, 'components', 'core-quote', 'QuotationDrawer.tsx'), 'utf8');
    assert.match(drawer, /Item attachments/);
    assert.match(drawer, /<ItemMediaStrip media=\{it\.media\}/);
    const panel = readFileSync(join(FRONTEND_SRC, 'crm', 'OrderPanel.tsx'), 'utf8');
    assert.match(panel, /<ItemMediaStrip media=\{it\.media\}/);
  });
});
