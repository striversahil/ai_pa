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
    // Desktop side-panel max-width must not be overridden to full-screen.
    assert.doesNotMatch(drawer, /max-w-none/);
    assert.match(drawer, /w-full \$\{width\}/);
    assert.match(drawer, /safe-area-inset-top/);
    assert.match(drawer, /safe-area-inset-bottom/);
    assert.match(drawer, /h-11 w-11/);
    assert.match(drawer, /md:flex-nowrap/);
  });

  it('desktop sidebar keeps its md:flex branch (hidden only on phones)', () => {
    const sidebar = read('components', 'layout', 'Sidebar.tsx');
    assert.match(sidebar, /hidden[\s\S]{0,160}md:flex/);
    const page = read('app', 'page.tsx');
    assert.match(page, /<Sidebar /);
  });

  it('global CSS keeps mobile inputs at 16px, clips page overflow and bumps mobile-readable text', () => {
    const css = read('app', 'globals.css');
    assert.match(css, /@media \(max-width: 767px\)/);
    assert.match(css, /input, select, textarea \{ font-size: 16px !important; \}/);
    assert.match(css, /overflow-x: hidden/);
    assert.match(css, /\.mobile-readable \{ font-size: 14px/);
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

  it('ReviewDrawer keeps Lead Stage item tabs, drops them in Quote Stage and uses mobile-readable spacing', () => {
    const s = read('components', 'management-review', 'ReviewDrawer.tsx');
    assert.match(s, /grid-cols-1[\s\S]{0,120}sm:grid-cols-2 lg:grid-cols-4/);
    assert.match(s, /enquiryStage\(sel\) === "lead"/);
    assert.match(s, /\{showTabs && items\.length > 0 && \(/);
    assert.match(s, /<ItemDeskTabs /);
    assert.match(s, /itemFilter=\{shown \? \(i\) => shown\.has\(i\) : undefined\}/);
    assert.match(s, /closedSummary=\{!showTabs \|\| active === "all"\}/);
    assert.match(s, /mobile-readable/);
  });

  it('ManagementReview redesigns stage tabs/cards and passes the Lead Stage bucket props to the drawer', () => {
    const s = read('components', 'ManagementReview.tsx');
    assert.match(s, /role="tablist" aria-label="Review stage" className="grid grid-cols-1 gap-2 sm:grid-cols-2"/);
    assert.match(s, /STAGE_HINT\[s\]/);
    assert.match(s, /mobile-readable/);
    assert.match(s, /threads=\{managementQueryThreads\}/);
    assert.match(s, /preferred=\{drawerPreferred\}/);
    const board = read('components', 'management-review', 'StageBoard.tsx');
    assert.match(board, /flex flex-wrap gap-1\.5 rounded-2xl/);
    assert.doesNotMatch(board, /overflow-x-auto/);
  });

  it('ManagementRatesPanel keeps single Save, green discount visibility, vendor rates in Closed and sticky mobile action bar', () => {
    const s = read('components', 'ManagementRatesPanel.tsx');
    assert.match(s, /flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center/);
    assert.match(s, /sticky bottom-0 z-10[\s\S]{0,220}md:static/);
    assert.match(s, /w-full[\s\S]{0,240}sm:w-28/);
    // Closed/decision-made is the Quote Stage default with green discount lines and no Keep/Revise controls.
    assert.match(s, /enquiryStage\(enquiry\) === "quote"/);
    assert.doesNotMatch(s, /PriceBreakdown/);
    assert.match(s, /Vendor discount received/);
    assert.match(s, /Customer discount quoted/);
    // Full vendor-rate detail lives inside a closed-by-default <details> dropdown.
    assert.match(s, /<details className="group rounded-lg border/);
    assert.match(s, /vendor rates &amp; details \(\{rates\.length\}\)/);
    assert.doesNotMatch(s, /customer discount not recorded/);
    // The discount-review panel is gone from the Review Queue.
    assert.doesNotMatch(read('components', 'ManagementReview.tsx'), /DiscountAudit/);
    // Duplicate Management actions removed.
    assert.doesNotMatch(s, /part="actions"/);
    assert.doesNotMatch(s, /Finalize rates/);
    assert.doesNotMatch(s, /Confirm finalize/);
    assert.doesNotMatch(s, /Ask a query/);
    // Open queries render only when an item actually has one, with header facts.
    assert.match(s, /part="open" context=\{<ItemPriceFacts it=\{it\} \/>\}/);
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
