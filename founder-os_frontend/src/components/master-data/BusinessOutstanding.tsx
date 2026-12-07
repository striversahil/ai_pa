"use client";

// Business outstanding — the receivables view under a Customer Master account.
// It exists ONLY while the client has overdue money (grossDue > 0), so a
// fully-paid or advance-only client never shows an empty section. The ledger
// and situation are the Debtors Tracker's own store: one sync, two doors.
import { useCallback, useState } from "react";
import { BookOpen, IndianRupee, Wallet } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { getMasterLedger, getMasterOutstanding, saveMasterSituation } from "@/master-data/api";
import CustomerLedgerModal from "@/components/debtors-tracker/CustomerLedgerModal";
import { CUSTOMER_SITUATIONS, CUSTOMER_SITUATION_LABELS, formatINR, shortDate } from "@/debtors-tracker/types";
import { PROMISE_PRESET_DAYS, formatPromiseDate, promiseDateFromDays, promiseStatusLabel, todayIST } from "@/debtors-tracker/promise";

function Metric({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200/80 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/50">
      <div className="text-[9px] font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500">{label}</div>
      <div className={`mt-0.5 text-sm font-semibold tabular-nums ${tone ?? "text-zinc-900 dark:text-zinc-100"}`}>{value}</div>
      {hint && <div className="mt-0.5 text-[10px] text-zinc-400 dark:text-zinc-500">{hint}</div>}
    </div>
  );
}

export default function BusinessOutstanding({ customerId, allowSituation = false }: {
  customerId: string;
  /** Master editors and the live agent on this account may set the situation. */
  allowSituation?: boolean;
}) {
  const q = useLiveQuery(() => getMasterOutstanding(customerId), { events: ["debtors"], deps: [customerId] });
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [situation, setSituation] = useState("");
  const [promiseDate, setPromiseDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Stable on purpose: CustomerLedgerView keys its effect on this function.
  const loadLedger = useCallback(
    (_key: string, opts: { asOf?: string | null }) => getMasterLedger(customerId, opts),
    [customerId],
  );

  const customer = q.data?.matched ? q.data.customer : null;
  if (q.error || !customer || Number(customer.grossDue ?? 0) <= 0.005) return null;

  const situationLabel = CUSTOMER_SITUATION_LABELS[customer.situation as keyof typeof CUSTOMER_SITUATION_LABELS] ?? customer.situation;
  const promise = customer.promisedDate ? promiseStatusLabel(customer.promisedDate, todayIST()) : "";

  const openEditor = () => {
    setSituation(customer.situation || "");
    setPromiseDate(customer.promisedDate || "");
    setErr(null);
    setEditing(true);
  };

  const save = async () => {
    setErr(null);
    if (situation === "PROMISED_TO_PAY" && !promiseDate) {
      setErr("Pick the date the client promised to pay.");
      return;
    }
    setSaving(true);
    try {
      await saveMasterSituation(customerId, {
        situation,
        ...(situation === "PROMISED_TO_PAY" ? { promisedDate: promiseDate } : {}),
      });
      setEditing(false);
      q.refresh();
    } catch (e: any) {
      setErr(e?.message ?? "Could not save the situation");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 shadow-sm dark:border-amber-500/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
            <Wallet className="h-4 w-4" /> Business outstanding
          </h3>
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
            Receivable pending
          </span>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Metric label="Total receivable" value={formatINR(customer.totalReceivable)} hint={`${customer.invoiceCount} invoice${customer.invoiceCount === 1 ? "" : "s"}`} />
          <Metric label="Overdue" value={formatINR(customer.grossDue)} hint="Older than the due date" tone="text-rose-600 dark:text-rose-400" />
          <Metric label="Net after advances" value={formatINR(customer.netDue)} hint={`Advance ${formatINR(customer.advanceReceived)} applied`} />
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span>Last invoice: {shortDate(customer.lastInvoiceDate) || "—"}</span>
          <button type="button" onClick={() => setLedgerOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-white dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
            <BookOpen className="h-3 w-3" /> View / download ledger
          </button>
        </div>

        <div className="mt-3 rounded-xl border border-zinc-200/80 bg-white/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-semibold uppercase tracking-wide text-zinc-500">Client situation</span>
              <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 font-semibold text-zinc-700 dark:text-zinc-200">{situationLabel || "Not set"}</span>
              {promise && <span className="text-amber-700 dark:text-amber-300">Promise {formatPromiseDate(customer.promisedDate)} · {promise}</span>}
            </div>
            {allowSituation && !editing && (
              <button type="button" onClick={openEditor} className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 hover:underline dark:text-amber-300">
                <IndianRupee className="h-3 w-3" /> Set situation
              </button>
            )}
          </div>

          {editing && (
            <div className="mt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <select value={situation} onChange={(e) => setSituation(e.target.value)} aria-label="Client situation"
                  className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950">
                  <option value="">Not set</option>
                  {CUSTOMER_SITUATIONS.map((s) => <option key={s} value={s}>{CUSTOMER_SITUATION_LABELS[s]}</option>)}
                </select>
                {situation === "PROMISED_TO_PAY" && (
                  <>
                    <input type="date" value={promiseDate} min={todayIST()} onChange={(e) => setPromiseDate(e.target.value)} aria-label="Promised date"
                      className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950" />
                    {PROMISE_PRESET_DAYS.map((d) => (
                      <button key={d} type="button" onClick={() => setPromiseDate(promiseDateFromDays(todayIST(), d))}
                        className="rounded-full border border-zinc-300 px-2 py-0.5 text-[10px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
                        {d === 0 ? "Today" : `+${d}d`}
                      </button>
                    ))}
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={saving} onClick={save}
                  className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save"}</button>
                <button type="button" onClick={() => setEditing(false)} className="text-[11px] text-zinc-500">Cancel</button>
                <span className="text-[10px] text-zinc-400">Same situation as the Debtors tracker — edits sync both ways.</span>
              </div>
            </div>
          )}
          {err && <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{err}</p>}
        </div>
      </section>

      {ledgerOpen && <CustomerLedgerModal customer={customer} asOf={null} loadLedger={loadLedger} onClose={() => setLedgerOpen(false)} />}
    </>
  );
}