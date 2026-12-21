// debtors-ledger-tone.test.mjs — Guard: ledger row tone reflects invoice status.
//
// Paid invoices are light green; every other invoice (unpaid bill, including
// not-due and overdue buckets) is light red; receipts keep amber/zebra.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const view = readFileSync(
  join(root, 'founder-os_frontend', 'src', 'components', 'debtors-tracker', 'CustomerLedgerView.tsx'),
  'utf8',
);

describe('debtors ledger row tones', () => {
  it('paid invoices are green and unpaid bills light red', () => {
    assert.match(view, /entry\.status === "PAID"[\s\S]*?bg-emerald-50\/70/, 'paid invoice row must be light green');
    assert.match(view, /entry\.status === "PAID"[\s\S]*?bg-rose-50\/60/, 'unpaid bill row must be light red');
    assert.match(view, /rowTone\(entry, unapplied\.has\(entry\.id\)\)/, 'rows must use the status tone helper');
  });

  it('receipts keep amber for unapplied and zebra otherwise', () => {
    assert.match(view, /unapplied[\s\S]*?bg-amber-50\/60/, 'unapplied receipts stay amber');
    assert.match(view, /even:bg-zinc-50\/50/, 'normal receipt rows keep zebra');
  });

  it('the legend explains the colour coding', () => {
    assert.match(view, /Green rows are paid invoices, light red rows are unpaid bills/);
  });
});
