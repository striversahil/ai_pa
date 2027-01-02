// Pure expense ledger helpers for the HR Expenses tab.
// Mirrors founder-os_backend/src/automations/human-resources/service-parts/io.ts
// expense summary math (round2 at the totals, counts per type).
import type { HrExpense, HrExpenseSummary } from './types';

export type ExpenseMonthFilter = 'all' | string;

/** Month key for a ledger row: stored expenseMonth, else derived from expenseDate. */
export function expenseMonthOf(row: HrExpense): string {
  if (row.expenseMonth) return row.expenseMonth;
  return typeof row.expenseDate === 'string' ? row.expenseDate.slice(0, 7) : '';
}

/** Month filters present in the ledger, newest first. */
export function expenseMonths(rows: readonly HrExpense[]): string[] {
  const set = new Set<string>();
  for (const row of rows) {
    const month = expenseMonthOf(row);
    if (/^\d{4}-\d{2}$/.test(month)) set.add(month);
  }
  return [...set].sort().reverse();
}

export function filterExpensesByMonth(rows: readonly HrExpense[], month: ExpenseMonthFilter): HrExpense[] {
  if (month === 'all') return [...rows];
  return rows.filter((row) => expenseMonthOf(row) === month);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function summarizeExpenses(rows: readonly HrExpense[]): HrExpenseSummary {
  const fixed = rows.filter((r) => r.expenseType === 'fixed');
  const variable = rows.filter((r) => r.expenseType === 'variable');
  const fieldStaff = rows.filter((r) => r.expenseType === 'field_staff');
  const fixedTotal = fixed.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const variableTotal = variable.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const fieldStaffTotal = fieldStaff.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  return {
    fixedTotal: round2(fixedTotal),
    variableTotal: round2(variableTotal),
    fieldStaffTotal: round2(fieldStaffTotal),
    total: round2(fixedTotal + variableTotal + fieldStaffTotal),
    fixedCount: fixed.length,
    variableCount: variable.length,
    fieldStaffCount: fieldStaff.length,
  };
}
