// order-sheets.test.mjs — Guard: Product Order Sheets + Sales tab layout.
// Covers the base HTML/CSS template, resolved per-type renderer, media roles,
// preview/PDF-only surface, media preview fix, and Sales tab order/emphasis.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const be = (...p) => read(BACKEND_DIR, ...p);
const fe = (...p) => read(FRONTEND_SRC, ...p);

const renderMod = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'order-sheet-render.ts'))).href);
const tplMod = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'order-sheet-template-pure.ts'))).href);

const product = () => ({
  id: 'p1', key: 'conveyor_belt', label: 'Conveyor Belt', category: 'conveying_accessories',
  categories: ['conveying_accessories'], aliases: [], ask: [], active: true, concluded: false,
  concludedBy: '', concludedAt: null, typeSpecKey: 'belt_type', orderSheetEnabled: true,
  props: {
    belt_type: { type: 'array', label: 'Belt Type', enum: ['plain', 'chevron_belt'] },
    width_mm: { type: 'number', label: 'Width (mm)', min: 1 },
    cheveron_type: { type: 'array', label: 'Cheveron Type', enum: ['v_type', 'bull_type'], guideNote: 'Pick the chevron profile.' },
  },
  required: ['belt_type', 'width_mm'],
  rules: [],
  conditions: [{ key: 'cheveron_type', whenKey: 'belt_type', op: 'has', whenValue: 'chevron_belt', effect: 'required' }],
});

const attachment = (over = {}) => {
  const id = over.id ?? 'a1';
  return {
    id, productId: 'p1', specKey: 'belt_type', specValue: 'chevron_belt', role: 'other',
    title: 'Photo', kind: 'image', source: 'upload', fileName: 'photo.png', mime: 'image/png', size: 10,
    provider: '', url: `/api/product-line/attachments/${id}/file`, previewUrl: `/api/product-line/attachments/${id}/file`,
    embedUrl: '', downloadUrl: `/api/product-line/attachments/${id}/file?download=1`, openUrl: `/api/product-line/attachments/${id}/file`,
    createdAt: '', createdBy: '', ...over,
  };
};

describe('order-sheet renderer', () => {
  it('renders type variants, resolved required rows, choices/range and type media without the formula', () => {
    const attachments = [
      attachment({ id: 'photo', role: 'photo', title: 'Chevron photo' }),
      attachment({ id: 'diagram', role: 'diagram', title: 'Chevron drawing' }),
    ];
    const out = renderMod.renderOrderSheet({
      product: product(), attachments, template: tplMod.DEFAULT_ORDER_SHEET_TEMPLATE,
      type: 'chevron_belt', baseUrl: 'https://example.test',
    });
    assert.equal(out.selectedType, 'chevron_belt');
    assert.equal(out.typeSpecKey, 'belt_type');
    assert.deepEqual(out.typeChoices, ['plain', 'chevron_belt']);
    assert.match(out.html, /Conveyor Belt/);
    assert.match(out.html, /Chevron photo/);
    assert.match(out.html, /Chevron drawing/);
    assert.match(out.html, /\/api\/product-line\/attachments\/diagram\/file/);
    assert.match(out.html, /class="variant active">chevron belt/);
    assert.match(out.html, /Must have/);
    assert.match(out.html, /Pick the chevron profile\./);
    assert.match(out.html, /<select name="spec_cheveron_type"/);
    assert.match(out.html, /Product video/);
    assert.match(out.html, /No product video attached for this type\./);
    const must = out.html.slice(out.html.indexOf('Must have'), out.html.indexOf('Optional'));
    assert.match(must, /Cheveron Type/, 'required for chevron_belt');
    assert.match(must, /Width \(mm\)/);
    assert.equal(must.includes('Belt Type'), false, 'type spec not repeated in Must have');
    assert.equal(must.includes('spec_belt_type'), false, 'type spec has no spec input');
    assert.equal(out.html.includes('{{'), false, 'all placeholders replaced');
    assert.equal(out.html.includes('whenKey'), false, 'formula never rendered');
    assert.equal(out.html.includes('effect'), false);
  });

  it('renders Product video and custom disposition attachments', () => {
    const attachments = [
      attachment({ id: 'vid', role: 'video', kind: 'video', title: 'Demo video', url: '/api/product-line/attachments/vid/file', previewUrl: '' }),
      attachment({ id: 'guide', role: 'custom', roleLabel: 'Installation guide', kind: 'pdf', title: 'Install guide', url: '/api/product-line/attachments/guide/file', previewUrl: '' }),
    ];
    const out = renderMod.renderOrderSheet({
      product: product(), attachments, template: tplMod.DEFAULT_ORDER_SHEET_TEMPLATE, type: 'chevron_belt',
    });
    assert.match(out.html, /<video src="\/api\/product-line\/attachments\/vid\/file" controls/);
    assert.match(out.html, /Installation guide/);
    assert.match(out.html, /Install guide/);
  });

  it('plain type does not require chevron fields and falls back to available images', () => {
    const only = attachment({ id: 'img1', role: 'other', specValue: 'plain', title: 'Plain photo' });
    const out = renderMod.renderOrderSheet({
      product: product(), attachments: [only], template: tplMod.DEFAULT_ORDER_SHEET_TEMPLATE, type: 'plain',
    });
    const must = out.html.slice(out.html.indexOf('Must have'), out.html.indexOf('Optional'));
    assert.equal(must.includes('Cheveron Type'), false);
    assert.match(out.html, /Plain photo/);
    assert.match(out.html, /No measurement diagram attached for this type/);
  });

  it('default template has the reference layout and sanitizer strips scripts', () => {
    const tpl = tplMod.DEFAULT_ORDER_SHEET_TEMPLATE;
    for (const token of tplMod.ORDER_SHEET_PLACEHOLDERS) assert.ok(tpl.includes(token), `${token} in default template`);
    assert.match(tpl, /class="sheet"/);
    assert.match(tpl, /What to measure/);
    assert.match(tpl, /Product photo/);
    const cleaned = tplMod.cleanOrderSheetTemplate('<div onclick="x()">ok</div><script>alert(1)</script>');
    assert.equal(cleaned.includes('<script'), false);
    assert.equal(cleaned.includes('onclick'), false);
    assert.match(cleaned, /ok/);
  });
});

describe('order-sheet data + routes', () => {
  it('migration adds the toggle + media role forward-only on schema and shim', () => {
    const mig = be('migrations', '0287_product_order_sheets.sql');
    assert.match(mig, /ALTER TABLE "ProductItem" ADD COLUMN "orderSheetEnabled"/);
    assert.match(mig, /ALTER TABLE "ProductAttachment" ADD COLUMN "role"/);
    assert.match(be('prisma', 'schema.prisma'), /orderSheetEnabled Boolean @default\(false\)/);
    assert.match(be('prisma', 'schema.prisma'), /role\s+String\s+@default\("other"\)/);
    assert.match(be('src', 'shared', 'd1-prisma.ts'), /ProductItem: \['active', 'concluded', 'orderSheetEnabled'\]/);
    assert.match(be('src', 'automations', 'product-line', 'catalog-live.ts'), /orderSheetEnabled/);
    assert.match(be('src', 'automations', 'product-line', 'catalog-live.ts'), /guideNote/);
  });

  it('attachment previews fix uploaded images + support roles', () => {
    const att = be('src', 'automations', 'product-line', 'attachments.ts');
    assert.match(att, /const uploadPreview = kind === 'image' \? fileUrl : ''/);
    assert.match(att, /export type AttachmentRole/);
    assert.match(att, /export async function updateAttachmentRole/);
    const route = be('src', 'worker', 'routes', 'product-line-attachments.ts');
    assert.match(route, /app\.patch\('\/api\/product-line\/attachments\/:id'/);
    assert.match(route, /form\.get\('role'\)/);
    const card = fe('components', 'attachments', 'AttachmentCard.tsx');
    assert.match(card, /aspect-\[4\/3\]/);
    assert.match(card, /object-contain/);
    assert.match(card, /AttachmentRolePicker/);
    assert.match(card, /Disposition/);
    const roles = fe('product-line', 'attachment-roles.ts');
    assert.match(roles, /Product video/);
    assert.match(roles, /Custom…/);
    const picker = fe('components', 'attachments', 'AttachmentRolePicker.tsx');
    assert.match(picker, /Custom disposition/);
    assert.match(picker, /ATTACHMENT_ROLE_OPTIONS/);
    const library = fe('components', 'attachments', 'AttachmentLibrary.tsx');
    assert.match(library, /Disposition \/ role for new attachment/);
    assert.match(library, /grid-cols-1 gap-3 lg:grid-cols-\[minmax\(0,300px\)_minmax\(0,1fr\)\]/);
    assert.match(library, /sm:grid-cols-12/);
    assert.match(library, /roleLabel: role === "custom"/);
    const mig2 = be('migrations', '0288_attachment_disposition.sql');
    assert.match(mig2, /ADD COLUMN "roleLabel"/);
    assert.match(be('src', 'automations', 'product-line', 'attachments.ts'), /cleanAttachmentDisposition/);
    assert.match(att, /'diagram' \| 'photo' \| 'video' \| 'other' \| 'custom'/);
  });

  it('template store + DM template routes + order-sheet render route are gated and Worker-only', () => {
    const store = be('src', 'automations', 'product-line', 'order-sheet-template.ts');
    assert.match(store, /product-line:order-sheet-template/);
    assert.match(store, /setting\.upsert/);
    const dmRoute = be('src', 'worker', 'routes', 'digital-marketing-product-database.ts');
    assert.match(dmRoute, /requireDigitalMarketing/);
    assert.match(dmRoute, /order-sheet-template\/preview/);
    assert.match(dmRoute, /app\.patch\('\/api\/digital-marketing\/product-database\/products\/:id\/order-sheet'/);
    assert.match(dmRoute, /updateProduct\(c\.req\.param\('id'\) \?\? '', \{ orderSheetEnabled: enabled \}, 'full'\)/);
    assert.match(be('src', 'automations', 'digital-marketing', 'product-database.ts'), /orderSheetEnabled: !!p\.orderSheetEnabled/);
    const route = be('src', 'worker', 'routes', 'order-sheets.ts');
    assert.match(route, /app\.get\('\/api\/order-sheets\/:productId'/);
    assert.match(route, /canReadCatalogue/);
    assert.match(route, /ScopeKeys\.Telecalling/);
    assert.match(be('src', 'worker.ts'), /registerOrderSheetRoutes\(app\)/);
    assert.equal(existsSync(join(BACKEND_DIR, 'src', 'routes', 'order-sheets.ts')), false);
    assert.equal(existsSync(join(BACKEND_DIR, 'migrations', '0287_product_order_sheets.sql')), true);
  });
});

describe('order-sheet UI', () => {
  it('DM Product Database carries the editable base template with preview', () => {
    const tab = fe('components', 'digital-marketing', 'ProductDatabaseTab.tsx');
    assert.match(tab, /OrderSheetTemplateEditor/);
    const editor = fe('components', 'digital-marketing', 'OrderSheetTemplateEditor.tsx');
    assert.match(editor, /useOrderSheetTemplate/);
    assert.match(editor, /previewOrderSheetTemplate/);
    assert.match(editor, /saveOrderSheetTemplate/);
    assert.match(editor, /<textarea/);
    assert.match(editor, /srcDoc=\{preview\.html\}/);
    assert.match(editor, /sandbox="allow-same-origin"/);
    assert.match(editor, /PLACEHOLDERS/);
    const detail = fe('components', 'digital-marketing', 'ProductDatabaseDetail.tsx');
    assert.match(detail, /Approve order sheet/);
    assert.match(detail, /setDmProductOrderSheet/);
    assert.match(detail, /OrderSheetViewer/);
    assert.match(detail, /product\.orderSheetEnabled/);
    const dmApi = fe('digital-marketing', 'api.ts');
    assert.match(dmApi, /product-database\/products\/\$\{encodeURIComponent\(productId\)\}\/order-sheet/);
  });

  it('Product Line has Order sheets tab + product toggle and Sales shows preview for enabled products', () => {
    const panel = fe('components', 'product-line', 'ProductLinePanel.tsx');
    assert.match(panel, /OrderSheetsTab/);
    assert.match(panel, /"order-sheets"/);
    const tab = fe('components', 'product-line', 'OrderSheetsTab.tsx');
    assert.match(tab, /OrderSheetViewer/);
    assert.match(tab, /orderSheetEnabled/);
    const editor = fe('components', 'product-line', 'ProductEditor.tsx');
    assert.match(editor, /orderSheetEnabled: orderSheet/);
    const detail = fe('components', 'sales-products', 'SalesProductDetail.tsx');
    assert.match(detail, /product\.orderSheetEnabled/);
    assert.match(detail, /OrderSheetViewer/);
    const viewer = fe('components', 'order-sheet', 'OrderSheetViewer.tsx');
    assert.match(viewer, /useOrderSheet/);
    assert.match(viewer, /downloadRenderedHtmlPdf/);
    assert.match(viewer, /sandbox="allow-same-origin"/);
    assert.match(viewer, /Print \/ PDF/);
    assert.match(viewer, /typeChoices/);
    assert.doesNotMatch(viewer, /submissions|submitOrder/i, 'preview/PDF only — no submission persistence');
  });
});

describe('Sales tabs: Analyzer removed, Dispatch beside Quotes, frequent tabs highlighted', () => {
  it('tab order + emphasis + legacy redirect live in the shared tabs file', () => {
    const tabs = fe('sales', 'tabs.ts');
    assert.equal(tabs.includes('"analyzer"'), false);
    assert.equal(tabs.includes('key: "analyzer"'), false);
    assert.match(tabs, /analyzer: "quotation"/);
    const order = ['key: "quick-capture"', 'key: "quotation"', 'key: "dispatch"', 'key: "products"'].map((x) => tabs.indexOf(x));
    assert.ok(order.every((n) => n > 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], 'Lead Engine → Quotes → Dispatch → Products');
    for (const key of ['quick-capture', 'quotation', 'dispatch']) {
      const line = tabs.split('\n').find((l) => l.includes(`key: "${key}"`)) ?? '';
      assert.match(line, /emphasis: true/, `${key} highlighted`);
    }
    const bar = fe('components', 'ui', 'TabBar.tsx');
    assert.match(bar, /emphasis\?: boolean/);
    assert.match(bar, /t\.emphasis/);
  });

  it('Analyzer is gone from both Sales surfaces and its old component/model are deleted', () => {
    for (const rel of ['components/SalesWorkspace.tsx', 'views/workspace/SalesHeadDashboard.tsx']) {
      const src = fe(...rel.split('/'));
      assert.equal(src.includes('QuoteAnalyzer'), false, rel);
      assert.equal(src.includes('Analyzer'), false, rel);
    }
    assert.equal(existsSync(join(FRONTEND_SRC, 'components', 'QuoteAnalyzer.tsx')), false);
    assert.equal(existsSync(join(FRONTEND_SRC, 'core-quote', 'analyzer.ts')), false);
  });
});
