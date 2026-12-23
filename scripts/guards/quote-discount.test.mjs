// Guard: a Management customer discount travels to Sales as a real quotation
// line discount (founder ask 2026-12-17; final-rate-is-list correction 2026-12-23).
//
// Management's entered final rate IS the quote line rate/list — never inflated
// into a derived list. The customer discount applies directly to that rate:
//
//   enquiry: finalRate 1680, finalDiscountPercent 20
//   quote:   rate 1680 (list), discountPct 20 → taxable 1344
//
// This guard locks the money mirror (computeLine), the prefill, the
// persistence shape and the accept→SO net-rate handoff.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'pure.ts')));
const queues = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'queues.ts')));
const accept = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'accept-rows.ts')));
const fe = await import(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'document.ts'), { alias: { '@': FRONTEND_SRC } }));
const pricing = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'pricing.ts'), { alias: { '@': FRONTEND_SRC } }));
const read = (...p) => readFileSync(join(...p), 'utf8');
const beSrc = (...p) => read(BACKEND_DIR, 'src', 'modules', 'core-quote', ...p);
const feSrc = (...p) => read(FRONTEND_SRC, ...p);

describe('list rate from the committed net', () => {
  it('recovers the list price at the same discount', () => {
    assert.equal(be.listRateFromNet(1680, 20), 2100);
    assert.equal(be.listRateFromNet(950, 28), 1319.4444);
    assert.equal(be.listRateFromNet(1845, 40), 3075);
    // no discount / fully discounted → the net is the only safe number
    assert.equal(be.listRateFromNet(1200, 0), 1200);
    assert.equal(be.listRateFromNet(1200, 100), 1200);
    assert.equal(pricing.listRateFromNet(1680, 20), 2100);
    assert.equal(pricing.discountAmountFromNet(1680, 20), 420);
  });
});

describe('quote prefill forwards the discount', () => {
  it('passes Management\'s final rate straight as the quote line rate and applies the discount to it', () => {
    const [line] = queues.prefillItems([{
      name: 'Chain Lock', qty: '1', spec: '12B1', finalRate: 1680, finalDiscountPercent: 20,
    }], 18);
    assert.equal(line.rate, 1680);
    assert.equal(line.discountPct, 20);
    const money = be.computeLine({ qty: 1, rate: line.rate, discountPct: line.discountPct, gstPct: line.gstPct }, 'exclusive');
    assert.equal(be.round2(money.amount - money.gstAmount), 1344);
  });

  it('leaves an undiscounted line exactly as before', () => {
    const [line] = queues.prefillItems([{ name: 'Belt', qty: '2 pcs', finalRate: 1000 }], 18);
    assert.equal(line.rate, 1000);
    assert.equal(line.discountPct, 0);
  });

  it('discount is disclosure-only in Management pricing math (never reduces vendor base)', () => {
    assert.equal(pricing.finalFromMargin(850, 30, 30), 1105);
    assert.equal(pricing.marginFromFinal(850, 30, 1105), 30);
    assert.equal(pricing.rowFinalFromDraft(850, 30, { mode: 'percent', pct: '30', final: '' }, null), null);
    assert.equal(pricing.rowFinalFromDraft(850, 30, { mode: 'final', pct: '', final: '750' }, null), 750);
  });

  it('the full prefill→normalize round-trip keeps Management\'s rate as list and discounts it', () => {
    for (const [rate, d] of [[1680, 20], [950, 28], [1845, 40], [735, 35], [715, 35], [430, 28]]) {
      const [seed] = queues.prefillItems([{ name: 'x', qty: '1', finalRate: rate, finalDiscountPercent: d }], 18);
      const line = be.normalizeItem(seed, 0, 18, 'exclusive');
      assert.equal(line.rate, rate, `list stays Management's rate ${rate}`);
      assert.equal(be.round2(line.amount - line.gstAmount), be.round2(rate * (1 - d / 100)), `net for ${rate} at ${d}%`);
      assert.equal(line.discountPct, d);
    }
  });

  it('a 100% discount applies to Management\'s rate instead of inventing or dropping it', () => {
    const [line] = queues.prefillItems([{ name: 'Free', qty: '1', finalRate: 500, finalDiscountPercent: 100 }], 18);
    assert.equal(line.rate, 500);
    assert.equal(line.discountPct, 100);
  });
});

describe('quote line money mirror', () => {
  for (const mode of ['exclusive', 'inclusive']) {
    it(`computeLine ${mode} agrees across FE/BE with a discount`, () => {
      for (const c of [
        { qty: 1, rate: 2100, discountPct: 20, gstPct: 18 },
        { qty: 2.5, rate: 99.99, discountPct: 7.5, gstPct: 12 },
        { qty: 7, rate: 1319.4444, discountPct: 28, gstPct: 28 },
        { qty: 1, rate: 1000, discountPct: 10, gstPct: 0 },
      ]) {
        assert.deepEqual(fe.computeLine(c, mode), be.computeLine(c, mode), `${mode} ${JSON.stringify(c)}`);
      }
    });
  }

  it('normalizeItem clamps and stores discountPct', () => {
    const item = be.normalizeItem({ name: 'Belt', qty: 1, rate: 2100, gstPct: 18, discountPct: 150 }, 0, 18, 'exclusive');
    assert.equal(item.discountPct, 100);
    assert.equal(item.amount, 0);
  });

  it('the document prints the discount against the list rate', () => {
    const line = { no: 1, itemIndex: 0, name: 'Belt', description: '', qty: 1, unit: 'pc', rate: 2100, discountPct: 20, gstPct: 18, gstAmount: 302.4, amount: 1982.4, rateSource: 'management' };
    const d = fe.lineDiscount(line.discountPct, line.qty, line.rate);
    assert.equal(d.gross, 2100);
    assert.equal(d.discount, 420);
    assert.equal(be.round2(d.gross - d.discount), 1680);
  });
});

describe('accept hands the net price to the floor', () => {
  it('stores the discounted net rate, not the list rate', () => {
    const q = {
      quoteNo: 'EST-26120001', clientName: 'Acme', currency: 'INR', total: 1982.4, region: 'R2', shipAddress: '',
    };
    const { lines } = accept.buildOrderRows(q, [{
      no: 1, itemIndex: 0, name: 'Belt', description: '', qty: 1, unit: 'pc', rate: 2100,
      discountPct: 20, gstPct: 18, gstAmount: 302.4, amount: 1982.4, rateSource: 'management',
    }], { id: 'so', soNumber: 'SO-26120001', org: 'R2', day: '2026-12-17', now: '2026-12-17T05:00:00.000Z', actor: 'root' });
    assert.equal(lines[0].rate, 1680);
    assert.equal(lines[0].itemTotal, 1680);
    assert.equal(be.round2(lines[0].rate * lines[0].qty), lines[0].itemTotal);
  });
});

describe('the screens carry the discount', () => {
  it('the Sales enquiry card renders final rate + discount without inflating a list', () => {
    const sales = feSrc('components', 'SpecificationsSection.tsx');
    assert.doesNotMatch(sales, /discount hidden in enquiry-tracker/);
    assert.doesNotMatch(sales, /listRateFromNet/);
    assert.match(sales, /Final ₹/);
    assert.match(sales, /% off/);
  });

  it('Management labels it as the customer discount, requires Final ₹, and never auto-fills vendor discount', () => {
    const mgmt = feSrc('components', 'ManagementRatesPanel.tsx');
    assert.match(mgmt, /Customer disc\. %/);
    assert.doesNotMatch(mgmt, /Use vendor/);
    assert.match(mgmt, /Final ₹ required/);
    assert.match(mgmt, /Sales sees: final/);
    assert.doesNotMatch(mgmt, /listRateFromNet/);
  });

  it('quote creation + editing expose the Disc % field and persist it', () => {
    const editor = feSrc('components', 'core-quote', 'QuoteItemEditor.tsx');
    assert.match(editor, /Disc %/);
    assert.match(editor, /discountPct/);
    assert.match(beSrc('store.ts'), /discountPct/);
    assert.match(beSrc('types.ts'), /discountPct/);
    assert.match(read(BACKEND_DIR, 'migrations', '0254_quote_line_discount.sql'), /discountPct REAL NOT NULL DEFAULT 0/);
  });
});