"use client";

// components/field-logger/ExpenseTab.tsx — one daily expense report.
//
// Four heads, server-computed total, receipts attached per head. The total
// shown here is display-only: the server re-totals paise on submit.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import {
  fetchMyExpenses, openFieldReceipt, submitFieldExpense, uploadExpenseReceipt,
  type ExpenseInput, type FieldExpense,
} from "@/field-logger/api";

const INPUT = "w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100";
const LABEL = "block text-[10px] font-bold uppercase tracking-wider text-zinc-500";

function num(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

export default function ExpenseTab({ token, today }: { token: string; today: string }) {
  const [form, setForm] = useState<ExpenseInput>({
    day: today, fromPlace: "", toPlace: "", dealerName: "",
    localFares: "", stationFares: "", hotelStay: "", outstationMeal: "",
  });
  const [history, setHistory] = useState<FieldExpense[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const refresh = () => {
    fetchMyExpenses(token).then(
      (out) => setHistory(out.rows ?? []),
      () => undefined,
    );
  };
  useEffect(refresh, [token]);

  const total = ["localFares", "stationFares", "hotelStay", "outstationMeal"]
    .map((k) => num(String(form[k as keyof ExpenseInput] ?? "")))
    .reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
  const amountsValid = ["localFares", "stationFares", "hotelStay", "outstationMeal"]
    .every((k) => Number.isFinite(num(String(form[k as keyof ExpenseInput] ?? ""))));

  const submit = async () => {
    if (!form.fromPlace.trim() || !form.toPlace.trim() || !form.dealerName.trim()) {
      setError("Starting place, destination and dealer are required");
      return;
    }
    if (!amountsValid) { setError("Amounts must be non-negative numbers"); return; }
    setBusy(true); setError(null); setNotice("");
    try {
      const out = await submitFieldExpense(token, form);
      setNotice(out.created ? `Expense filed — total ₹${out.expense.total.toFixed(2)}, pending review.` : "Today's report updated.");
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Submit failed"); }
    finally { setBusy(false); }
  };

  const attach = async (expenseId: string, file: File | undefined) => {
    if (!file) return;
    setUploading(expenseId); setError(null);
    try {
      await uploadExpenseReceipt(token, expenseId, file);
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed"); }
    finally { setUploading(null); }
  };

  const open = async (receiptId: string, name: string) => {
    try {
      const url = await openFieldReceipt(token, receiptId);
      window.open(url, "_blank", "noopener");
    } catch (e) { setError(e instanceof Error ? e.message : `Cannot open ${name}`); }
  };

  const set = (k: keyof ExpenseInput, v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div><label className={LABEL}>Date *</label>
          <input type="date" className={`${INPUT} mt-1`} value={form.day} max={today} onChange={(e) => set("day", e.target.value)} /></div>
        <div><label className={LABEL}>Dealer visited *</label>
          <input className={`${INPUT} mt-1`} value={form.dealerName} onChange={(e) => set("dealerName", e.target.value)} placeholder="Mill / client" /></div>
        <div><label className={LABEL}>Starting place *</label>
          <input className={`${INPUT} mt-1`} value={form.fromPlace} onChange={(e) => set("fromPlace", e.target.value)} /></div>
        <div><label className={LABEL}>Destination *</label>
          <input className={`${INPUT} mt-1`} value={form.toPlace} onChange={(e) => set("toPlace", e.target.value)} /></div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {([
          ["localFares", "Local fares *"],
          ["stationFares", "Station fares *"],
          ["hotelStay", "Hotel stay *"],
          ["outstationMeal", "Outstation meal *"],
        ] as const).map(([k, label]) => (
          <div key={k}><label className={LABEL}>{label}</label>
            <input className={`${INPUT} mt-1`} inputMode="decimal" placeholder="₹0"
              value={String(form[k] ?? "")} onChange={(e) => set(k, e.target.value)} /></div>
        ))}
      </div>

      <div className="flex items-center justify-between rounded-xl bg-indigo-500/10 px-3 py-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">Total expense</span>
        <span className="text-lg font-extrabold text-indigo-700 dark:text-indigo-200">₹{total.toFixed(2)}</span>
      </div>

      {error && <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{error}</p>}
      {notice && <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">{notice}</p>}
      <Button className="w-full" disabled={busy} onClick={() => void submit()}>
        {busy ? "Filing…" : "Submit daily expense"}
      </Button>

      {history.length > 0 && (
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-zinc-500">My expenses</p>
          <ul className="mt-1 space-y-2">
            {history.slice(0, 10).map((h) => (
              <li key={h.id} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <b className="text-sm">{h.day}</b>
                  <span className="text-[10px] font-extrabold uppercase text-zinc-500">{h.status}</span>
                  <b className="text-sm">₹{Number(h.total).toFixed(2)}</b>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-zinc-500">{h.fromPlace} → {h.toPlace} · {h.dealerName}</p>
                {h.reviewNote && <p className="mt-0.5 text-[11px] italic text-zinc-500">Review: {h.reviewNote}</p>}
                {h.receipts.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {h.receipts.map((r) => (
                      <button type="button" key={r.id} onClick={() => void open(r.id, r.name)}
                        className="cursor-pointer rounded-full border border-zinc-300 bg-transparent px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
                        🧾 {r.name}
                      </button>
                    ))}
                  </div>
                )}
                {h.status === "pending" && (
                  <label className="mt-1 block cursor-pointer text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                    {uploading === h.id ? "Uploading…" : "+ Attach proof"}
                    <input type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.webp"
                      disabled={uploading === h.id}
                      onChange={(e) => { void attach(h.id, e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
