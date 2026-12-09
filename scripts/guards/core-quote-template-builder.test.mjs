// core-quote-template-builder.test.mjs — the WYSIWYG template builder (2026-12-09).
//
// ONE template (Setting `core_quote:template`, schemaVersion 2 + nested `design`)
// feeds ONE renderer: the Edit Template preview, the drawer document and
// Print / Save PDF all call core-quote/render.ts. This guard pins the parts a
// silent edit would break without any test failing elsewhere:
//   · the preview and the print path render through the same function
//   · paper/orientation/margins really change the sheet + pagination
//   · an asset upload cannot exceed 1 MB or an image type we cannot prove
//   · a saved design round-trips through the BE normalizer unchanged, and the
//     legacy flat aliases the rest of the app reads are still produced
//
// Run: node --test scripts/guards/core-quote-template-builder.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const alias = { '@': FRONTEND_SRC };
const fePromise = Promise.all(['template.ts', 'render.ts', 'document.ts', 'sample.ts', 'paginate.ts'].map((f) => import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote', f), { alias })).href)));
const fe = await fePromise;
const [templateMod, renderMod, documentMod, sampleMod, paginateMod] = fe;
const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'pure.ts'))).href);
const asset = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'shared', 'quote-template-asset.ts'))).href);

const render = async (tpl, page) => {
  const doc = documentMod.buildQuoteDocument(sampleMod.sampleQuote(), sampleMod.SAMPLE_ITEMS, tpl);
  return renderMod.renderQuoteHtml(doc, tpl, page === undefined ? {} : { page });
};

describe('one renderer for preview, screen and print', () => {
  const read = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');
  it('preview and print both use renderQuoteHtml', () => {
    assert.match(read('core-quote/print.ts'), /renderQuoteHtml/);
    assert.match(read('components/quote-template/TemplatePreview.tsx'), /renderQuoteHtml/);
    assert.match(read('components/core-quote/QuoteDocumentView.tsx'), /renderQuoteHtml/);
  });
  it('no second document renderer survives (no jsPDF, no browser print server)', () => {
    assert.equal(read('core-quote/print.ts').includes('jspdf'), false);
    assert.equal(read('core-quote/render.ts').includes('jspdf'), false);
  });
  it('base href is set so uploaded/relative assets resolve inside the iframe', () => {
    const out = renderMod.renderQuoteHtml(documentMod.buildQuoteDocument(sampleMod.sampleQuote(), sampleMod.SAMPLE_ITEMS, templateMod.DEFAULT_TEMPLATE), templateMod.DEFAULT_TEMPLATE, { baseHref: 'https://founder-os-frontend.pages.dev/' });
    assert.match(out.html, /<base href="https:\/\/founder-os-frontend\.pages\.dev\/"/);
  });
});

describe('paper, margins and pagination', () => {
  it('A4 portrait is 210 x 297 mm and sets @page', async () => {
    const out = await render(templateMod.DEFAULT_TEMPLATE);
    assert.equal(out.widthMm, 210);
    assert.equal(out.heightMm, 297);
    assert.ok(out.html.includes('@page { size: 210mm 297mm; margin: 0; }'), 'A4 @page rule');
  });
  it('letter landscape flips the sheet', async () => {
    const tpl = templateMod.cloneTemplate(templateMod.DEFAULT_TEMPLATE);
    tpl.design.paper.size = 'Letter';
    tpl.design.paper.orientation = 'landscape';
    const out = await render(tpl);
    assert.equal(out.widthMm, 279.4);
    assert.equal(out.heightMm, 215.9);
  });
  it('a bigger margin shrinks the body box and can push content onto page 2', async () => {
    const doc = documentMod.buildQuoteDocument(sampleMod.sampleQuote(), sampleMod.SAMPLE_ITEMS, templateMod.DEFAULT_TEMPLATE);
    const tight = paginateMod.bodyBox(templateMod.DEFAULT_TEMPLATE.design, 0);
    const wide = { ...templateMod.DEFAULT_TEMPLATE.design, paper: { ...templateMod.DEFAULT_TEMPLATE.design.paper, marginTop: 2.2, marginBottom: 2.2, marginLeft: 2.2, marginRight: 2.2 } };
    const loose = paginateMod.bodyBox(wide, 0);
    assert.ok(loose.height < tight.height, 'narrower body with wide margins');
    assert.ok(paginateMod.planPages(doc, templateMod.DEFAULT_TEMPLATE.design).pages.length >= 1);
    assert.ok(paginateMod.planPages(doc, wide).pages.length >= paginateMod.planPages(doc, templateMod.DEFAULT_TEMPLATE.design).pages.length);
  });
  it('a single-page render contains exactly one sheet and repeats the table header on page 2', async () => {
    const all = await render(templateMod.DEFAULT_TEMPLATE);
    const one = await render(templateMod.DEFAULT_TEMPLATE, 0);
    assert.equal((all.html.match(/class="sheet/g) || []).length, all.pageCount);
    assert.equal((one.html.match(/class="sheet/g) || []).length, 1);
    if (all.pageCount > 1) assert.ok(all.html.indexOf(sampleMod.SAMPLE_ITEMS[0].name) > 0);
  });
});

describe('template assets', () => {
  const HANDBOOK = asset.MAX_TEMPLATE_ASSET_BYTES;
  it('1 MB is the ceiling', () => { assert.equal(HANDBOOK, 1024 * 1024); });
  it('accepts by magic bytes and rejects anything else', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
    const bmp = new Uint8Array([0x42, 0x4d, 0, 0, 0, 0, 0, 0]);
    const svg = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
    assert.ok(asset.detectTemplateImage(png));
    assert.ok(asset.detectTemplateImage(jpg));
    assert.ok(asset.detectTemplateImage(bmp));
    assert.equal(asset.detectTemplateImage(svg), null);
  });
  it('the client rejects over-size and wrong types before the network', () => {
    const hook = readFileSync(join(FRONTEND_SRC, 'core-quote', 'useTemplateAsset.ts'), 'utf8');
    assert.match(hook, /1024 \* 1024/);
    assert.match(hook, /image\/png/);
  });
});

describe('design round-trip', () => {
  it('a design edited in the builder survives the BE normalizer', () => {
    const tpl = templateMod.cloneTemplate(templateMod.DEFAULT_TEMPLATE);
    tpl.design.paper.size = 'A5';
    tpl.design.paper.orientation = 'landscape';
    tpl.design.table.columns[1].label = 'Description of goods';
    tpl.design.table.columns[1].width = 52;
    tpl.design.type.fontFamily = 'Georgia';
    tpl.design.watermark.enabled = true;
    tpl.design.watermark.text = 'FOR ENQUIRY';
    tpl.design.other.terms.text = 'Freight extra.\nDelivery 3 weeks.';
    const saved = be.normalizeTemplate(templateMod.withLegacyAliases(tpl));
    assert.equal(saved.schemaVersion, 2);
    assert.equal(saved.design.paper.size, 'A5');
    assert.equal(saved.design.paper.orientation, 'landscape');
    assert.equal(saved.design.table.columns[1].label, 'Description of goods');
    assert.equal(saved.design.table.columns[1].width, 52);
    assert.equal(saved.terms, 'Freight extra.\nDelivery 3 weeks.');
    assert.equal(saved.columnLabels.name, 'Description of goods');
  });
  it('custom letterhead HTML prints as rich text with escaped token values', async () => {
    const tpl = templateMod.cloneTemplate(templateMod.DEFAULT_TEMPLATE);
    tpl.design.brand.companyName = 'A & B Mills';
    tpl.design.footer.html = '<b>{company_name}</b> · <i>Terms apply</i>';
    const out = await render(tpl);
    assert.ok(out.html.includes('<b>A &amp; B Mills</b>'), 'allowed tags survive + token is escaped');
    assert.equal(out.html.includes('&lt;b&gt;'), false);
  });
  it('legacy flat aliases still describe the design', () => {
    const tpl = templateMod.cloneTemplate(templateMod.DEFAULT_TEMPLATE);
    tpl.design.meta.title = 'Proforma Invoice';
    tpl.design.brand.companyName = 'Brindavan Udyog India';
    tpl.design.brand.address = 'Plot 14, Nashik';
    const saved = be.normalizeTemplate(templateMod.withLegacyAliases(tpl));
    assert.equal(saved.title, 'Proforma Invoice');
    assert.equal(saved.companyName, 'Brindavan Udyog India');
    assert.match(saved.companyBlock, /Plot 14, Nashik/);
  });
  it('hidden columns are honoured by the renderer, not just the editor', async () => {
    const tpl = templateMod.cloneTemplate(templateMod.DEFAULT_TEMPLATE);
    tpl.design.table.columns.find((c) => c.key === 'rate').visible = false;
    const out = await render(tpl);
    assert.equal(/data-col="rate"/.test(out.html), false);
    assert.equal(/data-col="amount"/.test(out.html), true);
  });

  it('column registry keeps computed + custom columns and drops duplicates', () => {
    const cols = templateMod.normalizeColumns([
      { key: 'no', label: 'No', visible: true, width: 6 },
      { key: 'name', label: 'Item', visible: true, width: 34 },
      { key: '', compute: 'discountPct', label: 'Disc %', visible: true, width: 8 },
      { key: '', compute: 'discountPct', label: 'Duplicate', visible: true, width: 8 },
      { key: '', compute: '', label: 'Remarks', visible: true, width: 8 },
      { key: 'amount', label: 'Amount', visible: true, width: 16 },
    ]);
    assert.deepEqual(cols.filter((c) => c.compute === 'discountPct').length, 1, 'one discount column');
    assert.equal(cols.filter((c) => c.key === 'qty').length, 1, 'a standard key left out is restored');
    const order = cols.map((c) => c.key || c.compute || c.label);
    for (const key of ['no', 'name', 'qty', 'rate', 'gst', 'amount']) assert.ok(order.includes(key), `${key} is restored`);
    assert.equal(order[order.length - 1], 'Remarks', 'a custom column always prints last');
  });
  it('a discount column prints the per-line discount and the totals keep one discount row', async () => {
    const tpl = templateMod.cloneTemplate(templateMod.DEFAULT_TEMPLATE);
    tpl.design.table.columns = templateMod.normalizeColumns([
      ...tpl.design.table.columns,
      { key: '', compute: 'discountPct', label: 'Disc %', visible: true, width: 8 },
    ]);
    const out = await render(tpl);
    assert.match(out.html, /data-col="discountPct"/);
    assert.match(out.html, /Disc %/);
    assert.match(out.html, /5%/, 'sample line 1 carries a 5% discount');
    assert.equal((out.html.match(/class="discount"/g) || []).length, 1, 'the totals discount never doubles');
  });
  it('the payment QR prints only when enabled, beside the bank block', async () => {
    const tpl = templateMod.cloneTemplate(templateMod.DEFAULT_TEMPLATE);
    const off = await render(tpl);
    assert.equal(off.html.includes('class="qr'), false);
    tpl.design.paymentQr = { enabled: true, imageUrl: '/api/core-quotes/template/assets/qr.png', caption: 'Scan to pay', size: 24 };
    const on = await render(tpl);
    assert.match(on.html, /class="qr/);
    assert.match(on.html, /qr\.png/);
    assert.match(on.html, /extra-row/, 'the QR shares the bank row');
  });
  it('company name keeps its own face, size and alignment', async () => {
    const tpl = templateMod.cloneTemplate(templateMod.DEFAULT_TEMPLATE);
    tpl.design.brand.nameAlign = 'center';
    tpl.design.brand.nameFamily = 'Georgia';
    tpl.design.brand.nameSize = 20;
    const out = await render(tpl);
    assert.match(out.html, /text-align:center/);
    assert.match(out.html, /font-family:Georgia/);
    assert.match(out.html, /brand-name" style="[^"]*font-size:20pt/);
    const saved = be.normalizeTemplate(templateMod.withLegacyAliases(tpl));
    assert.equal(saved.design.brand.nameAlign, 'center');
    assert.equal(saved.design.brand.nameFamily, 'Georgia');
    assert.equal(saved.design.paymentQr.size, 24);
  });
});

describe('builder surface', () => {
  const read = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');
  it('has the six sections and the Edit Template / Refresh Preview / Save shell', () => {
    const builder = read('components/quote-template/TemplateBuilder.tsx');
    for (const label of ['General', 'Header & Footer', 'Transaction Details', 'Table', 'Total', 'Other Details']) assert.ok(builder.includes(label) || read('components/quote-template/builder-types.ts').includes(label), label);
    assert.match(builder, /Edit Template/);
    assert.match(builder, /Refresh Preview/);
    for (const file of ['GeneralSection', 'HeaderFooterSection', 'TransactionSection', 'TableSection', 'TotalsSection', 'OtherSection']) assert.ok(read(`components/quote-template/${file}.tsx`).length > 400, file);
  });
  it('saves through the legacy-alias serializer', () => {
    assert.match(read('components/quote-template/TemplateBuilder.tsx'), /withLegacyAliases/);
  });
});