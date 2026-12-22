// Guard: the four Management Panel tabs are mobile-native (2026-12-22).
//
// Desktop grids/tables stay as-is behind `hidden md:block`; every fixed-width
// desktop table/grid has a `md:hidden` card fallback on phones. Shared shell
// pieces keep phone inputs at 16px (no iOS zoom), full-screen drawers with
// safe-area padding, and touch-sized primary controls.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND_SRC } from './_bundle.mjs';

const read = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');

describe('shared mobile foundations', () => {
  it('Drawer is full-screen on mobile with safe-area padding and touch close button', () => {
    const drawer = read('components', 'ui', 'Drawer.tsx');
    assert.match(drawer, /max-w-none/);
    assert.match(drawer, /safe-area-inset-top/);
    assert.match(drawer, /safe-area-inset-bottom/);
    assert.match(drawer, /h-11 w-11/);
    assert.match(drawer, /md:flex-nowrap/);
  });

  it('global CSS keeps mobile inputs at 16px and clips page overflow', () => {
    const css = read('app', 'globals.css');
    assert.match(css, /@media \(max-width: 767px\)/);
    assert.match(css, /input, select, textarea \{ font-size: 16px !important; \}/);
    assert.match(css, /overflow-x: hidden/);
  });

  it('shared buttons meet the 44px touch target on mobile only', () => {
    const button = read('components', 'ui', 'Button.tsx');
    assert.match(button, /min-h-11 md:h-8/);
    const tokens = read('components', 'ui', 'tokens.ts');
    assert.match(tokens, /primaryBtn[\s\S]{0,80}min-h-11 md:min-h-0/);
  });

  it('the main shell reserves bottom-nav + safe-area space on mobile', () => {
    const page = read('app', 'page.tsx');
    assert.match(page, /safe-area-inset-bottom/);
  });
});

describe('Review Queue mobile fallbacks', () => {
  it('ManagementReview renders mobile enquiry cards and keeps the desktop table hidden on phones', () => {
    const s = read('components', 'ManagementReview.tsx');
    assert.match(s, /renderEnquiryCards/);
    assert.match(s, /space-y-2 md:hidden/);
    assert.match(s, /hidden md:block/);
  });

  it('ReviewDrawer stacks facts and keeps item tabs sticky inside the drawer', () => {
    const s = read('components', 'management-review', 'ReviewDrawer.tsx');
    assert.match(s, /grid-cols-1[\s\S]{0,120}sm:grid-cols-2 lg:grid-cols-4/);
    assert.match(s, /sticky top-\[64px\][\s\S]{0,160}md:top-\[57px\]/);
  });

  it('ManagementRatesPanel stacks pricing controls and has a sticky mobile action bar', () => {
    const s = read('components', 'ManagementRatesPanel.tsx');
    assert.match(s, /flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center/);
    assert.match(s, /sticky bottom-0 z-10[\s\S]{0,220}md:static/);
    assert.match(s, /w-full[\s\S]{0,240}sm:w-28/);
  });

  it('DiscountAudit actions go full-width on phones', () => {
    const s = read('components', 'management-rates-panel', 'DiscountAudit.tsx');
    assert.match(s, /flex-col gap-2[\s\S]{0,80}sm:flex-row/);
    assert.match(s, /min-h-11 w-full/);
  });
});

describe('Quotes mobile fallbacks', () => {
  it('QuoteItemEditor keeps the desktop table and adds a mobile card editor', () => {
    const s = read('components', 'core-quote', 'QuoteItemEditor.tsx');
    assert.match(s, /space-y-2 md:hidden/);
    assert.match(s, /hidden overflow-x-auto[\s\S]{0,80}md:block/);
    assert.match(s, /Add item/);
    assert.match(s, /h-10 w-10/);
  });

  it('QuotationBoard/Drawer and Edit Details wrap or stack on phones', () => {
    const board = read('components', 'core-quote', 'QuotationBoard.tsx');
    assert.match(board, /basis-full/);
    const drawer = read('components', 'core-quote', 'QuotationDrawer.tsx');
    assert.match(drawer, /p-0 md:p-5/);
    const edit = read('components', 'core-quote', 'QuoteEditDetails.tsx');
    assert.match(edit, /sticky bottom-0[\s\S]{0,220}md:static/);
    const create = read('components', 'core-quote', 'CreateQuoteDrawer.tsx');
    assert.match(create, /w-full sm:w-auto/);
  });
});

describe('Product Line mobile fallbacks', () => {
  for (const [label, file, marker] of [
    ['ProductsTab', 'ProductsTab.tsx', /md:hidden/],
    ['SalesRateTab', 'SalesRateTab.tsx', /md:hidden/],
    ['RatesSheet', 'RatesSheet.tsx', /md:hidden/],
    ['VendorsTab', 'VendorsTab.tsx', /md:hidden/],
    ['RateImporter', 'RateImportPreviewList.tsx', /md:hidden/],
  ]) {
    it(`${label} has a mobile card path alongside the desktop grid`, () => {
      const s = read('components', 'product-line', file);
      assert.match(s, marker);
      assert.match(s, /hidden[\s\S]{0,120}md:block/);
    });
  }

  it('SpecFieldGrid stacks labels over inputs on phones', () => {
    const s = read('components', 'product-line', 'SpecFieldGrid.tsx');
    assert.match(s, /grid-cols-1[\s\S]{0,120}md:grid-cols-\[minmax\(0,180px\)_1fr\]/);
  });

  it('Product Line drawers use responsive grids and sticky mobile actions', () => {
    const prod = read('components', 'product-line', 'ProductEditor.tsx');
    assert.match(prod, /grid-cols-1 gap-3 sm:grid-cols-2/);
    assert.match(prod, /sticky bottom-0[\s\S]{0,220}md:static/);
    const rate = read('components', 'product-line', 'RateDrawer.tsx');
    assert.match(rate, /sticky bottom-0[\s\S]{0,220}md:static/);
    const imp = read('components', 'product-line', 'RateImporter.tsx');
    assert.match(imp, /sticky bottom-0[\s\S]{0,220}md:static/);
  });
});

describe('Dispatch mobile fallbacks', () => {
  it('SalesDispatchPanel wraps header/filters and keeps cards touch-friendly', () => {
    const s = read('components', 'SalesDispatchPanel.tsx');
    assert.match(s, /basis-full sm:min-w-\[220px\]/);
    assert.match(s, /min-h-11 shrink-0/);
    const card = read('crm', 'SalesOrderCard.tsx');
    assert.match(card, /min-h-11/);
  });

  it('OrderPanel is full-screen on mobile with mobile line cards and sticky footer actions', () => {
    const s = read('crm', 'OrderPanel.tsx');
    assert.match(s, /max-w-none[\s\S]{0,120}md:max-w-3xl/);
    assert.match(s, /space-y-2 md:hidden/);
    assert.match(s, /hidden overflow-hidden[\s\S]{0,80}md:block/);
    assert.match(s, /safe-area-inset-bottom/);
    assert.match(s, /min-h-11/);
  });

  it('DispatchCash has a mobile card list beside the desktop table', () => {
    const s = read('crm', 'DispatchCash.tsx');
    assert.match(s, /space-y-2 md:hidden/);
    assert.match(s, /hidden overflow-hidden[\s\S]{0,80}md:block/);
  });

  it('dispatch Edit Details inherits mobile QuoteItemEditor cards and full-width actions', () => {
    const s = read('crm', 'order-panel', 'EditDetails.tsx');
    assert.match(s, /QuoteItemEditor/);
    assert.match(s, /w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row/);
  });
});
