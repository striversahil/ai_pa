// crm-cash-import.test.mjs — Guard: the dispatch-cash expense paste.
//
// Founder request 2026-12-09: inside Dispatch cash, paste a Tally/Excel expense
// sheet (party · invoice · transporter · jhali · bilty · other charges are the
// DESCRIPTION) and book the SUB TOTAL of every row as one out/expense entry.
//
// The frontend parser is a MIRROR of the backend one (instant preview vs the
// authoritative import), so this guard runs both over one corpus and fails on
// any drift. Money law: SUB TOTAL is the only figure booked — the charge heads
// are description and are never summed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = await import(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'accounts', 'cash-import.ts')));
const fe = await import(bundleToFile(join(FRONTEND_SRC, 'crm', 'cash-import.ts'), { alias: { '@': FRONTEND_SRC } }));

const HEADER = ['PARTY NAME', 'INVOICE NUM', 'TRANSPORTER NAME', 'JHALI CHARGE', 'BILTY CHARGE', 'OTHER CHARGES', 'SUB TOTAL'];
const tsr = (rows) => rows.map((row) => row.join('\t')).join('\n');

const SAMPLE = tsr([
  HEADER,
  ['', '', '', '', '', 'NIMBU PANI (DP SIR)', '20'],
  ['', '', '', '', '', 'WATER', '10'],
  ['THE MILLING MEGA', 'BUI/TI0030', 'GREAT INDIA TPT', '40', '50', '', '90'],
  ['ML AGRO', 'BUI/TI0028', '', '', '', 'WOODEN FRAME', '130'],
  ['R.M AGRO TECH', 'BUI/TI0022', '', '', '', 'AUTO RAMESH ENGG TO KAMLA MKT', '250'],
  ['ONLINE FLIPKART', '', '', '', '', 'MAGNET 15 X3--20QTY @ 18', '360'],
  ['ONLINE FLIPKART', '', '', '', '', 'MAGNET 25 X25--1QTY @ 350', '350'],
  ['SIDDHARTH FOOD', 'BUI/TI0026', '', '', '', 'KANEJA TO OFFICE RIKSHA PULLEY', '40'],
]);

const CORPUS = {
  sample: SAMPLE,
  crlf: SAMPLE.replace(/\n/g, '\r\n'),
  headerless: tsr([
    ['THE MILLING MEGA', 'BUI/TI0030', 'GREAT INDIA TPT', '40', '50', '', '90'],
  ]),
  // Same sheet, columns in a different order and no transporter column.
  reordered: tsr([
    ['SUB TOTAL', 'OTHER CHARGES', 'BILTY CHARGE', 'JHALI CHARGE', 'INVOICE NUM', 'PARTY NAME'],
    ['90', '', '50', '40', 'BUI/TI0030', 'THE MILLING MEGA'],
  ]),
  // Excel wraps a cell containing a tab / newline / quote in "…".
  quoted: tsr([
    HEADER,
    ['"ACME"', '"INV\t1"', '""', '""', '""', '"spring\nwasher"', '"\u20b9 1,250.50"'],
  ]),
  totalsOnly: tsr([
    HEADER,
    ['A', 'I1', '', '', '', 'note', '100'],
    ['', '', '', '', '', '', '100'],
  ]),
  badRows: tsr([
    HEADER,
    ['A', '', '', '', '', 'note', ''],
    ['A', '', '', '', '', 'note', '0'],
    ['A', '', '', '', '', 'note', 'abc'],
    ['', '', '', '', '', '', '90'],
  ]),
  noSubtotal: tsr([
    ['PARTY NAME', 'INVOICE NUM', 'TRANSPORTER NAME', 'JHALI CHARGE'],
    ['A', 'I1', 'T', '40'],
  ]),
  mismatch: tsr([HEADER, ['X', 'I1', 'T', '40', '10', 'note', '90']]),
  repeatedHeader: tsr([
    HEADER,
    ['A', 'I1', 'T', '', '', 'note', '10'],
    HEADER,
    ['B', 'I2', 'T', '', '', 'note', '20'],
  ]),
  wrongWidth: tsr([['A', 'B', 'C']]),
  empty: '   \n\n  ',
};

describe('crm cash import — mirror + money law', () => {
  it('the frontend parser agrees with the backend parser on every fixture', () => {
    for (const [name, text] of Object.entries(CORPUS)) {
      assert.deepEqual(fe.parseCashSheet(text), be.parseCashSheet(text), 'parseCashSheet drifted: ' + name);
      for (const row of be.parseCashSheet(text).rows) {
        const draft = be.cashEntryFor(row, '2026-12-09');
        assert.deepEqual(fe.cashEntryFor(row, '2026-12-09'), draft, 'cashEntryFor drifted: ' + name);
        assert.deepEqual(fe.cashDedupeKey(draft), be.cashDedupeKey(draft), 'cashDedupeKey drifted: ' + name);
      }
    }
  });

  it('books the SUB TOTAL of every row — never the sum of the charge heads', () => {
    const preview = be.parseCashSheet(SAMPLE);
    assert.equal(preview.mode, 'header');
    assert.equal(preview.rows.length, 8);
    assert.equal(preview.total, 1250);
    assert.deepEqual(preview.skipped, []);
    // 40 + 50 charge heads, 90 booked: the sheet's own total wins.
    assert.equal(be.parseCashSheet(CORPUS.mismatch).rows[0].amount, 90);
    assert.equal(be.parseCashSheet(CORPUS.mismatch).total, 90);
  });

  it('maps a sheet row to the ledger exactly as the floor reads it', () => {
    const preview = be.parseCashSheet(SAMPLE);
    const milling = preview.rows.find((row) => row.party === 'THE MILLING MEGA');
    assert.deepEqual(be.cashEntryFor(milling, '2026-12-09'), {
      day: '2026-12-09',
      direction: 'out',
      kind: 'expense',
      amount: 90,
      party: 'THE MILLING MEGA',
      ref: 'BUI/TI0030',
      purpose: 'Jhali 40 · Bilty 50',
      note: 'Transporter: GREAT INDIA TPT',
    });
    const agro = preview.rows.find((row) => row.party === 'ML AGRO');
    assert.equal(be.cashEntryFor(agro, '2026-12-09').purpose, 'WOODEN FRAME');
    assert.equal(agro.amount, 130);
    assert.equal(be.cashEntryFor(agro, '2026-12-09').ref, 'BUI/TI0028');
    // A charge head that is prose stays prose; zero joins nothing.
    const magnet = preview.rows.find((row) => row.other.indexOf('MAGNET 15') === 0);
    assert.equal(be.cashEntryFor(magnet, '2026-12-09').purpose, 'MAGNET 15 X3--20QTY @ 18');
    assert.equal(magnet.jhali, '');
  });

  it('skips a header total row, blank and non-positive amounts, and says why', () => {
    const totals = be.parseCashSheet(CORPUS.totalsOnly);
    assert.equal(totals.rows.length, 1);
    assert.equal(totals.total, 100);
    assert.equal(totals.skipped.length, 1);
    assert.match(totals.skipped[0].reason, /sheet total/);
    const bad = be.parseCashSheet(CORPUS.badRows);
    assert.equal(bad.rows.length, 0);
    assert.equal(bad.skipped.length, 4);
    assert.match(bad.skipped[1].reason, /more than 0/);
    assert.match(bad.problem, /every line was skipped/);
  });

  it('reads quoted Excel cells, CRLF copies and a headerless sheet', () => {
    const quoted = be.parseCashSheet(CORPUS.quoted);
    assert.equal(quoted.rows.length, 1);
    assert.equal(quoted.rows[0].party, 'ACME');
    assert.equal(quoted.rows[0].invoice, 'INV 1');
    assert.equal(quoted.rows[0].other, 'spring washer');
    assert.equal(quoted.rows[0].amount, 1250.5);
    assert.deepEqual(be.parseCashSheet(CORPUS.crlf), be.parseCashSheet(SAMPLE));
    const plain = be.parseCashSheet(CORPUS.headerless);
    assert.equal(plain.mode, 'positional');
    assert.equal(plain.rows[0].amount, 90);
    const reordered = be.parseCashSheet(CORPUS.reordered);
    assert.equal(reordered.mode, 'header');
    assert.equal(reordered.rows[0].party, 'THE MILLING MEGA');
    assert.equal(be.cashEntryFor(reordered.rows[0], '2026-12-09').purpose, 'Jhali 40 · Bilty 50');
  });

  it('refuses a header without SUB TOTAL, a wrong width and an empty paste', () => {
    assert.match(be.parseCashSheet(CORPUS.noSubtotal).problem, /No SUB TOTAL column/);
    assert.match(be.parseCashSheet(CORPUS.wrongWidth).skipped[0].reason, /expected 7 columns/);
    assert.match(be.parseCashSheet(CORPUS.empty).problem, /Nothing to parse/);
    const repeated = be.parseCashSheet(CORPUS.repeatedHeader);
    assert.equal(repeated.rows.length, 2);
    assert.equal(repeated.skipped.length, 1);
    assert.match(repeated.skipped[0].reason, /repeated header/);
  });

  it('caps one paste and refuses rather than truncating', () => {
    assert.equal(be.CASH_IMPORT_MAX_ROWS, 200);
    assert.equal(fe.CASH_IMPORT_MAX_ROWS, 200);
    const rows = [HEADER];
    for (let i = 0; i < 201; i += 1) rows.push(['P' + i, '', '', '', '', 'note', '1']);
    const over = be.parseCashSheet(tsr(rows));
    assert.equal(over.rows.length, 201);
    assert.match(over.problem, /more than 200/);
  });

  it('a re-paste dedupes on the ledger, not inside the paste', () => {
    const draft = be.cashEntryFor(be.parseCashSheet(SAMPLE).rows[2], '2026-12-09');
    assert.equal(
      be.cashDedupeKey(draft),
      be.cashDedupeKey({ ...draft, party: '  ' + draft.party.toLowerCase(), purpose: draft.purpose + '  ' }),
    );
    assert.notEqual(be.cashDedupeKey(draft), be.cashDedupeKey({ ...draft, day: '2026-12-10' }));
    assert.notEqual(be.cashDedupeKey(draft), be.cashDedupeKey({ ...draft, amount: 91 }));
    const source = readFileSync(join(BACKEND_DIR, 'src', 'automations', 'accounts', 'cash.ts'), 'utf8');
    assert.match(source, /const booked = new Set\(existing\.map/);
    assert.doesNotMatch(source, /booked\.add/);
  });
});

describe('crm cash import — wiring', () => {
  const route = readFileSync(join(BACKEND_DIR, 'src', 'worker', 'routes', 'crm-cash.ts'), 'utf8');
  const core = readFileSync(join(BACKEND_DIR, 'src', 'automations', 'accounts', 'cash.ts'), 'utf8');
  const dialog = readFileSync(join(FRONTEND_SRC, 'crm', 'CashImportDialog.tsx'), 'utf8');
  const panel = readFileSync(join(FRONTEND_SRC, 'crm', 'DispatchCash.tsx'), 'utf8');
  const api = readFileSync(join(FRONTEND_SRC, 'crm', 'api.ts'), 'utf8');
  const beSource = readFileSync(join(BACKEND_DIR, 'src', 'automations', 'accounts', 'cash-import.ts'), 'utf8');
  const feSource = readFileSync(join(FRONTEND_SRC, 'crm', 'cash-import.ts'), 'utf8');

  it('is one gated, validated, broadcast endpoint', () => {
    assert.ok(route.indexOf("app.post('/api/crm/cash/import'") > -1);
    assert.ok(route.indexOf("app.post('/api/crm/cash/import'") < route.indexOf("app.patch('/api/crm/cash/:id'"));
    assert.match(route, /requireCash\(c\)/);
    assert.match(route, /importCashExpenses\(body/);
    assert.match(route, /notifyLive\(c, \{ type: LiveEvent\.Accounts \}\)/);
    assert.match(route, /c\.json\(result, 201\)/);
    assert.match(core, /CASH_IMPORT_MAX_ROWS/);
    assert.match(core, /cleanCashInput\(cashEntryFor\(row, day\), false\)/);
    assert.match(core, /invalidateAccountsCache\(\)/);
  });

  it('keeps the frontend mirror labelled and the dialog off raw fetch', () => {
    assert.match(beSource, /MIRROR: founder-os_frontend\/src\/crm\/cash-import\.ts/);
    assert.match(feSource, /MIRROR: founder-os_backend\/src\/automations\/accounts\/cash-import\.ts/);
    assert.match(dialog, /from "@\/components\/Modal"/);
    assert.match(dialog, /crmApi\.importCash/);
    assert.doesNotMatch(dialog, /fetch\(/);
    assert.doesNotMatch(dialog, /fixed inset-0/);
    assert.match(api, /importCash: \(text: string, day: string\)/);
    assert.match(api, /"\/crm\/cash\/import"/);
  });

  it('offers the paste only where the viewer may write the ledger', () => {
    const button = panel.indexOf('Import expenses');
    assert.ok(button > -1);
    const gate = panel.lastIndexOf('{canAdd && (', button);
    assert.ok(gate > -1 && button - gate < 400, 'the import button must sit inside a canAdd gate');
    assert.match(panel, /<CashImportDialog/);
  });
});
