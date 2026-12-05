// debtors-export-disputed.test.mjs — Guard: the overdue-receivables CSV
// (the debtors dashboard's "Download as CSV") never lists a Disputed client.
//
// The founder's rule: a client flagged Disputed — the CRM situation picker or
// a free-text remark saying so — is not a collection call, so it must not
// reach the WhatsApp list. One builder feeds BOTH the header count and the
// file, so the exclusion lives in buildOverdueReceivableRows (FE only; the
// backend ledger mirror owns buckets, never this list).
//
// Run: `node --test "scripts/guards/*.test.mjs"` or this file directly.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const { buildOverdueReceivableRows, isDisputedClient, overdueReceivablesCsvRows } =
  await import(bundleToFile(join(FRONTEND_SRC, 'debtors-tracker', 'receivables-export.ts')));

const invoice = (customerName, patch = {}) => ({
  customerName, invoiceNo: `${customerName}/1`, invoiceDate: '2026-01-01',
  dueDate: '2026-01-31', balance: 1000, bucket: 'D31', contactPhone: '9876543210',
  ...patch,
});
const customer = (customerName, patch = {}) => ({
  customerName, phone: '9876543210', situation: '', situationRemarks: '', ...patch,
});
const names = (rows) => rows.map((r) => r.businessName).sort();

describe('overdue receivables CSV skips Disputed clients', () => {
  it('leaves out the DISPUTED situation even when other clients are collectible', () => {
    const invoices = [invoice('Alpha Foods'), invoice('Beta Traders')];
    const customers = [customer('Alpha Foods'), customer('Beta Traders', { situation: 'DISPUTED' })];
    assert.deepStrictEqual(names(buildOverdueReceivableRows(invoices, customers)), ['Alpha Foods']);
  });

  it('leaves out a client whose remark says Disputed, whatever the situation', () => {
    const invoices = [invoice('Gamma Mills'), invoice('Delta Agro')];
    const customers = [
      customer('Gamma Mills', { situation: 'NOT_ANSWERING', situationRemarks: 'Disputed — cheque bounce' }),
      customer('Delta Agro', { situationRemarks: 'dispute raised with management' }),
    ];
    assert.deepStrictEqual(buildOverdueReceivableRows(invoices, customers), []);
  });

  it('keeps a client with an unrelated remark (no false positive on Undisputed)', () => {
    const invoices = [invoice('Epsilon Steels')];
    const customers = [customer('Epsilon Steels', { situationRemarks: 'Undisputed balance, promised Friday' })];
    assert.deepStrictEqual(names(buildOverdueReceivableRows(invoices, customers)), ['Epsilon Steels']);
    assert.equal(isDisputedClient(undefined), false);
  });

  it('drops every bill of a disputed client, not just the latest', () => {
    const invoices = [
      invoice('Zeta Rubber', { invoiceNo: 'Z/1', balance: 500, bucket: 'D61' }),
      invoice('Zeta Rubber', { invoiceNo: 'Z/2', balance: 700, bucket: 'D91' }),
      invoice('Eta Tools', { invoiceNo: 'E/1' }),
    ];
    const customers = [customer('Zeta Rubber', { situation: 'disputed' }), customer('Eta Tools')];
    const rows = buildOverdueReceivableRows(invoices, customers);
    assert.deepStrictEqual(names(rows), ['Eta Tools']);
    const csv = overdueReceivablesCsvRows(rows, 3).flat().join(' | ');
    assert.ok(!csv.includes('Zeta Rubber'), csv);
    assert.ok(csv.includes('Eta Tools'), csv);
  });

  it('still keeps only live overdue bills (paid / not-due never exported)', () => {
    const invoices = [
      invoice('Theta Papers', { invoiceNo: 'T/1', bucket: 'D0' }),
      invoice('Theta Papers', { invoiceNo: 'T/2', bucket: 'PAID', balance: 0 }),
      invoice('Theta Papers', { invoiceNo: 'T/3', bucket: 'NOT_DUE' }),
    ];
    const rows = buildOverdueReceivableRows(invoices, [customer('Theta Papers')]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].billCount, 1);
    assert.equal(rows[0].billNumbers, 'T/1');
  });
});
