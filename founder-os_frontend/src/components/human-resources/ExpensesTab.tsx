"use client";

import React, { useEffect, useMemo, useState } from "react";
import ConfirmDialog from "../ui/ConfirmDialog";
import { DataTable } from "../ui/DataTable";
import type { DataColumn } from "../ui/DataTable";
import ExpenseFormModal from "./ExpenseFormModal";
import FundTopupModal from "./FundTopupModal";
import {
  EXPENSE_TYPES, EXPENSE_TYPE_LABEL, PAYMENT_MODE_LABEL,
  type ExpenseType, type HrDashboardData, type HrExpense, type HrFundTxn,
} from "@/hr/types";
import { jsonRequest, readError } from "@/hr/api";
import { currentMonthIST, dateLabel, isOwnExpense, money, monthLabel, shortDate } from "@/hr/format";
import { expenseMonths, filterExpensesByMonth, summarizeExpenses } from "@/hr/expenses";

function SummaryCard({ label, amount, count, tone }: { label: string; amount: number; count: number; tone: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2.5">
      <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">{label}</div>
      <div className={`mt-0.5 text-lg font-extrabold ${tone}`}>{money(amount)}</div>
      <div className="text-[10px] text-zinc-500">{count} {count === 1 ? "entry" : "entries"}</div>
    </div>
  );
}



export default function ExpensesTab({ data, month, canManage, me, onRefresh }: {
  data: HrDashboardData;
  month: string;
  canManage: boolean;
  me: { user: { email: string; name: string } } | null;
  onRefresh: () => void;
}) {
  const [type, setType] = useState<ExpenseType>("fixed");
  const [monthFilter, setMonthFilter] = useState<string>("all");
  const [form, setForm] = useState<{ open: boolean; expense: HrExpense | null }>({ open: false, expense: null });
  const [deleting, setDeleting] = useState<HrExpense | null>(null);
  const [fundForm, setFundForm] = useState<{ open: boolean; topup: HrFundTxn | null }>({ open: false, topup: null });
  const [deletingTopup, setDeletingTopup] = useState<HrFundTxn | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // The complete ledger (all months), independent of the HR dashboard's global
  // month picker. Older cached payloads without `all` fall back to the month rows.
  const allRows = useMemo(
    () => data.expenses.all ?? [...data.expenses.fixed, ...data.expenses.variable, ...data.expenses.fieldStaff],
    [data.expenses],
  );
  const months = useMemo(() => expenseMonths(allRows), [allRows]);
  useEffect(() => {
    if (monthFilter !== "all" && !months.includes(monthFilter)) setMonthFilter("all");
  }, [monthFilter, months]);
  const activeMonth = monthFilter === "all" || months.includes(monthFilter) ? monthFilter : "all";
  const filtered = useMemo(() => filterExpensesByMonth(allRows, activeMonth), [allRows, activeMonth]);
  const lists: Record<ExpenseType, HrExpense[]> = {
    fixed: filtered.filter((r) => r.expenseType === "fixed"),
    variable: filtered.filter((r) => r.expenseType === "variable"),
    field_staff: filtered.filter((r) => r.expenseType === "field_staff"),
  };
  const list = lists[type];
  const summary = useMemo(() => summarizeExpenses(filtered), [filtered]);
  const fund = data.fund ?? { topups: [], summary: { topupTotal: 0, officeTotal: 0, balance: 0, topupCount: 0 } };
  const formMonth = activeMonth === "all" ? currentMonthIST() : activeMonth;

  const columns: DataColumn<HrExpense>[] = [
    {
      key: "title", label: "Expense", sortValue: (r) => r.title,
      render: (r) => (
        <div className="min-w-0">
          <div className="font-semibold text-[var(--text-primary)]">{r.title}</div>
          {r.notes && <p className="max-w-[320px] truncate text-[10px] text-zinc-500">{r.notes}</p>}
        </div>
      ),
    },
    {
      key: "type", label: "Type", sortValue: (r) => r.expenseType,
      render: (r) => <span className="text-zinc-500">{EXPENSE_TYPE_LABEL[r.expenseType]}</span>,
    },
    {
      key: "category", label: "Category", sortValue: (r) => r.category ?? "",
      render: (r) => <span className="text-zinc-500">{r.category ?? "—"}</span>,
    },
    { key: "amount", label: "Amount", align: "right", sortValue: (r) => r.amount, render: (r) => <span className="font-bold">{money(r.amount)}</span> },
    { key: "date", label: "Date", sortValue: (r) => r.expenseDate ?? "", render: (r) => <span className="text-zinc-500">{shortDate(r.expenseDate)}</span> },
    {
      key: "paid", label: "Paid with", sortValue: (r) => r.paymentMode ?? "",
      render: (r) => <span className="text-zinc-500">{r.paymentMode ? PAYMENT_MODE_LABEL[r.paymentMode] : "—"}</span>,
    },
    { key: "by", label: "By", sortValue: (r) => r.createdBy ?? "", render: (r) => <span className="text-zinc-500">{r.createdBy ?? "—"}</span> },
    {
      key: "actions", label: "", align: "right",
      render: (r) => (isOwnExpense(r.createdBy, me, canManage) ? (
        <div className="flex justify-end gap-1">
          <button onClick={() => setForm({ open: true, expense: r })} className="rounded-md px-2 py-1 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Edit</button>
          <button onClick={() => setDeleting(r)} className="rounded-md px-2 py-1 text-[10px] font-semibold text-rose-500 hover:bg-rose-500/10">Delete</button>
        </div>
      ) : null),
    },
  ];

  const remove = async () => {
    if (!deleting) return;
    setBusy(true); setErr(null);
    try {
      const res = await jsonRequest(`/api/human-resources/expenses/${deleting.id}`, "DELETE");
      if (!res.ok) throw new Error(await readError(res));
      setDeleting(null);
      onRefresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Delete failed");
    } finally { setBusy(false); }
  };

  const removeTopup = async () => {
    if (!deletingTopup) return;
    setBusy(true); setErr(null);
    try {
      const res = await jsonRequest(`/api/human-resources/fund-topups/${deletingTopup.id}`, "DELETE");
      if (!res.ok) throw new Error(await readError(res));
      setDeletingTopup(null);
      onRefresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Delete failed");
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      {/* Office fund balance: lifetime funding minus lifetime fixed+variable spend */}
      <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">Office balance</div>
            <div className={`mt-0.5 text-2xl font-extrabold ${fund.summary.balance < 0 ? "text-rose-500" : "text-emerald-600 dark:text-emerald-400"}`}>
              {money(fund.summary.balance)}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500">
              Funded {money(fund.summary.topupTotal)} · Spent (office) {money(fund.summary.officeTotal)}
            </div>
          </div>
          <button onClick={() => setFundForm({ open: true, topup: null })} className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white">+ Add funding</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <SummaryCard label="Fixed" amount={summary.fixedTotal} count={summary.fixedCount} tone="text-indigo-500 dark:text-indigo-400" />
        <SummaryCard label="Variable" amount={summary.variableTotal} count={summary.variableCount} tone="text-amber-600 dark:text-amber-400" />
        <SummaryCard label="Field Staff" amount={summary.fieldStaffTotal} count={summary.fieldStaffCount} tone="text-sky-600 dark:text-sky-400" />
        <SummaryCard label="Total" amount={summary.total} count={summary.fixedCount + summary.variableCount + summary.fieldStaffCount} tone="text-zinc-900 dark:text-zinc-100" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {EXPENSE_TYPES.map((t) => {
            const active = type === t;
            const count = lists[t].length;
            return (
              <button key={t} onClick={() => setType(t)} className={`rounded-full border px-3 py-1.5 text-xs font-bold ${active ? "border-transparent bg-indigo-600 text-white" : "border-zinc-300 dark:border-zinc-700 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"}`}>
                {EXPENSE_TYPE_LABEL[t]} ({count})
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500">
            Month
            <select
              aria-label="Expense month filter"
              value={activeMonth}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="h-8 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200 outline-none focus:border-indigo-500"
            >
              <option value="all">All months</option>
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </label>
          <button onClick={() => setForm({ open: true, expense: null })} className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-bold text-white">Add expense</button>
        </div>
      </div>

      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">{err}</div>}

      <DataTable
        rows={list}
        columns={columns}
        rowKey={(r) => r.id}
        storeKey="hr.expenses.columns"
        minWidth={900}
        pageSize={50}
        empty={activeMonth === "all"
          ? `No ${EXPENSE_TYPE_LABEL[type].toLowerCase()} expenses recorded.`
          : `No ${EXPENSE_TYPE_LABEL[type].toLowerCase()} expenses recorded for ${monthLabel(activeMonth)}.`}
      />

      {fund.topups.length > 0 && (
        <details className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2">
          <summary className="cursor-pointer text-xs font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
            Funding history · {fund.summary.topupCount} {fund.summary.topupCount === 1 ? "entry" : "entries"} · {money(fund.summary.topupTotal)} received
          </summary>
          <div className="mt-2 space-y-1.5">
            {fund.topups.map((t) => (
              <div key={t.id} className="flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-zinc-800 dark:text-zinc-100">{t.title}</div>
                  <div className="text-[10px] text-zinc-500">
                    {t.txnDate ? dateLabel(t.txnDate) : ""}
                    {t.createdBy ? ` · by ${t.createdBy}` : ""}
                    {t.notes ? ` · ${t.notes}` : ""}
                  </div>
                </div>
                <span className="shrink-0 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">+{money(t.amount)}</span>
                {isOwnExpense(t.createdBy, me, canManage) && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button onClick={() => setFundForm({ open: true, topup: t })} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">Edit</button>
                    <button onClick={() => setDeletingTopup(t)} className="rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10">Delete</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </details>
      )}

      {form.open && (
        <ExpenseFormModal
          expense={form.expense}
          month={formMonth}
          initialType={type}
          onClose={() => setForm({ open: false, expense: null })}
          onSaved={onRefresh}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        title="Delete expense?"
        message={<>Delete <b>{deleting?.title}</b> ({deleting ? money(deleting.amount) : ""}) from {deleting?.expenseMonth ? monthLabel(deleting.expenseMonth) : monthLabel(data.expenses.month)}?</>}
        confirmLabel="Delete"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />

      {fundForm.open && (
        <FundTopupModal
          topup={fundForm.topup}
          onClose={() => setFundForm({ open: false, topup: null })}
          onSaved={onRefresh}
        />
      )}

      <ConfirmDialog
        open={!!deletingTopup}
        title="Delete funding entry?"
        message={<>Delete <b>{deletingTopup?.title}</b> ({deletingTopup ? money(deletingTopup.amount) : ""})? The office balance will go up by this amount.</>}
        confirmLabel="Delete"
        busy={busy}
        onConfirm={removeTopup}
        onCancel={() => setDeletingTopup(null)}
      />
    </div>
  );
}
