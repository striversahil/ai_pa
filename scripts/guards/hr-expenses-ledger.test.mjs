// hr-expenses-ledger.test.mjs — Guard: the HR Expenses tab reconciles the
// complete expense ledger (all months), while the dashboard's month summary
// stays month-scoped for existing badges/totals.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const exp = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'hr', 'expenses.ts'))).href);
const svc = await import(pathToFileURL(await bundleWorkerToFile([
  ['initD1', 'shared/prisma-d1.ts'],
  ['computeDashboard', 'automations/human-resources/service-parts/io.ts'],
])).href);

const ROWS = [
  { id: 'old-1', title: 'October rent', expenseType: 'fixed', amount: 1200.5, expenseDate: '2026-10-30', expenseMonth: '2026-10' },
  { id: 'old-2', title: 'October tea', expenseType: 'variable', amount: 80.25, expenseDate: '2026-10-31', expenseMonth: '2026-10' },
  { id: 'last-1', title: 'December milk', expenseType: 'fixed', amount: 744, expenseDate: '2026-12-15', expenseMonth: '2026-12' },
  { id: 'last-2', title: 'December travel', expenseType: 'variable', amount: 200, expenseDate: '2026-12-20', expenseMonth: '2026-12' },
  { id: 'last-3', title: 'December field', expenseType: 'field_staff', amount: 55.5, expenseDate: '2026-12-21', expenseMonth: '2026-12' },
  { id: 'now-1', title: 'January milk', expenseType: 'fixed', amount: 100, expenseDate: '2027-01-02', expenseMonth: '2027-01' },
];

describe('hr expenses ledger helpers', () => {
  it('lists every month present and filters the full ledger', () => {
    assert.deepEqual(exp.expenseMonths(ROWS), ['2027-01', '2026-12', '2026-10']);
    assert.equal(exp.filterExpensesByMonth(ROWS, 'all').length, 6);
    assert.deepEqual(exp.filterExpensesByMonth(ROWS, '2026-12').map((r) => r.id), ['last-1', 'last-2', 'last-3']);
    assert.deepEqual(exp.filterExpensesByMonth(ROWS, '2026-10').map((r) => r.id), ['old-1', 'old-2']);
  });

  it('derives the month from expenseDate when expenseMonth is missing', () => {
    assert.equal(exp.expenseMonthOf({ id: 'x', expenseType: 'fixed', amount: 1, expenseDate: '2026-11-05', expenseMonth: null }), '2026-11');
    assert.deepEqual(exp.expenseMonths([{ id: 'x', expenseType: 'fixed', amount: 1, expenseDate: '2026-11-05', expenseMonth: null }]), ['2026-11']);
  });

  it('summarises all months and one month with the backend rounding rule', () => {
    assert.deepEqual(exp.summarizeExpenses(exp.filterExpensesByMonth(ROWS, 'all')), {
      fixedTotal: 2044.5, variableTotal: 280.25, fieldStaffTotal: 55.5, total: 2380.25,
      fixedCount: 3, variableCount: 2, fieldStaffCount: 1,
    });
    assert.deepEqual(exp.summarizeExpenses(exp.filterExpensesByMonth(ROWS, '2026-12')), {
      fixedTotal: 744, variableTotal: 200, fieldStaffTotal: 55.5, total: 999.5,
      fixedCount: 1, variableCount: 1, fieldStaffCount: 1,
    });
  });
});

describe('hr expenses ledger wiring', () => {
  it('backend loads the complete ledger (no month filter) and exposes expenses.all', () => {
    const io = be('automations', 'human-resources', 'service-parts', 'io.ts');
    assert.doesNotMatch(io, /expenseMonth:\s*month\s*\}\s*\)\s*\n\s*orderBy/, 'expense list must not be month-scoped');
    assert.match(io, /prisma\.humanResourcesExpense\.findMany\(\{\s*\n\s*where:\s*\{\s*deleted:\s*false\s*\},\s*\n\s*orderBy:\s*\[\{\s*expenseDate:\s*'desc'\s*\}/);
    assert.match(io, /const allExpenses = allExpenseRaw\.map\(expenseJson\)/);
    assert.match(io, /const expenseRaw = allExpenseRaw\.filter\(\(e\) => e\.expenseMonth === month\)/);
    assert.match(io, /all:\s*allExpenses/);
    assert.match(io, /officeTotal = allExpenses/);
    assert.doesNotMatch(io, /lifetimeOfficeRaw/);
  });

  it('frontend Expenses tab defaults to all months with a local month filter', () => {
    const tab = fe('components', 'human-resources', 'ExpensesTab.tsx');
    assert.match(tab, /data\.expenses\.all/);
    assert.match(tab, /useState<string>\("all"\)/);
    assert.match(tab, /Expense month filter/);
    assert.match(tab, /All months/);
    assert.match(tab, /expenseMonths\(allRows\)/);
    assert.match(tab, /filterExpensesByMonth\(allRows, activeMonth\)/);
    assert.match(tab, /summarizeExpenses\(filtered\)/);
    assert.match(tab, /shortDate\(r\.expenseDate\)/);
    const types = fe('hr', 'types.ts');
    assert.match(types, /all\?: HrExpense\[\]/);
  });
});

describe('hr expenses ledger computeDashboard (real SQLite)', () => {
  it('returns every non-deleted expense across months and keeps monthly summary/totals intact', async () => {
    const tables = [
      'HumanResourcesMember', 'HumanResourcesTask', 'HumanResourcesTaskLog', 'HumanResourcesExpense',
      'HumanResourcesFundTxn', 'HumanResourcesInventoryItem', 'HumanResourcesInventoryTxn',
      'HumanResourcesInventoryCategory', 'HumanResourcesLeave', 'core_log', 'CacheGen',
    ];
    const { sql, db } = sqliteD1(tables);
    svc.initD1({ DB: db });
    const rows = [
      { id: 'oct-1', title: 'October rent', expenseType: 'fixed', amount: 1200.5, expenseDate: '2026-10-30', expenseMonth: '2026-10', deleted: 0 },
      { id: 'dec-1', title: 'December milk', expenseType: 'fixed', amount: 744, expenseDate: '2026-12-15', expenseMonth: '2026-12', deleted: 0 },
      { id: 'dec-2', title: 'December travel', expenseType: 'variable', amount: 200, expenseDate: '2026-12-20', expenseMonth: '2026-12', deleted: 0 },
      { id: 'dec-3', title: 'December field', expenseType: 'field_staff', amount: 55.5, expenseDate: '2026-12-21', expenseMonth: '2026-12', deleted: 0 },
      { id: 'jan-1', title: 'January milk', expenseType: 'fixed', amount: 100, expenseDate: '2027-01-02', expenseMonth: '2027-01', deleted: 0 },
      { id: 'deleted-1', title: 'Deleted expense', expenseType: 'fixed', amount: 999, expenseDate: '2026-12-01', expenseMonth: '2026-12', deleted: 1 },
    ];
    for (const row of rows) insertRow(sql, 'HumanResourcesExpense', row);
    const out = await svc.computeDashboard('2027-01-02', '2027-01', { scope: null, isAdmin: true });
    const live = sql.prepare(`SELECT id, expenseType, amount, expenseMonth FROM "HumanResourcesExpense" WHERE deleted = 0 ORDER BY expenseDate DESC, createdAt DESC`).all();
    assert.deepEqual(out.expenses.all.map((r) => r.id), live.map((r) => r.id), 'all rows match the DB ledger');
    assert.equal(out.expenses.all.length, live.length);
    const databaseTotal = live.reduce((sum, r) => sum + Number(r.amount), 0);
    const payloadTotal = out.expenses.all.reduce((sum, r) => sum + Number(r.amount), 0);
    assert.equal(payloadTotal, databaseTotal, 'all-time total matches DB');
    // Existing monthly list/summary remain scoped to the selected month (Jan).
    assert.deepEqual(out.expenses.fixed.map((r) => r.id), ['jan-1']);
    assert.equal(out.expenses.summary.total, 100);
    assert.equal(out.expenses.summary.fixedCount, 1);
    // Office balance is lifetime fixed + variable across every month (field_staff excluded).
    const officeDb = live.filter((r) => r.expenseType === 'fixed' || r.expenseType === 'variable').reduce((sum, r) => sum + Number(r.amount), 0);
    assert.equal(out.fund.summary.officeTotal, Math.round(officeDb * 100) / 100);
  });
});
