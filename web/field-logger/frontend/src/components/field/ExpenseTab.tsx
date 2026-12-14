// ExpenseTab — one daily expense report.
//
// Four heads, server-computed total, per-head receipt proofs (attach proof
// under each head, matching the expense form). The total shown here is
// display-only: the server re-totals paise on submit.
import { useEffect, useState } from "react";
import { Car, Check, Hotel, TrainFront, UtensilsCrossed, Wallet } from "lucide-react";
import {
  fetchMyExpenses, openReceipt, submitExpense, uploadReceipt,
  type ExpenseInput, type FieldExpense,
} from "../../lib/api";
import { money } from "../../lib/format";
import { Button, Card, Field, Notice } from "../UI";
import ExpenseHistoryCard from "./ExpenseHistoryCard";

function num(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

const HEADS = [
  { key: "localFares", label: "Local fares", hint: "Auto / cab", icon: Car },
  { key: "stationFares", label: "Station fares", hint: "Metro / bus", icon: TrainFront },
  { key: "hotelStay", label: "Hotel stay", hint: "", icon: Hotel },
  { key: "outstationMeal", label: "Outstation meal", hint: "", icon: UtensilsCrossed },
] as const;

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

  const total = (["localFares", "stationFares", "hotelStay", "outstationMeal"] as const)
    .map((k) => num(String(form[k] ?? "")))
    .reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
  const amountsValid = (["localFares", "stationFares", "hotelStay", "outstationMeal"] as const)
    .every((k) => Number.isFinite(num(String(form[k] ?? ""))));

  const submit = async () => {
    if (!form.fromPlace.trim() || !form.toPlace.trim() || !form.dealerName.trim()) {
      setError("Starting place, destination and dealer are required");
      return;
    }
    if (!amountsValid) { setError("Amounts must be non-negative numbers"); return; }
    setBusy(true); setError(null); setNotice("");
    try {
      const out = await submitExpense(token, form);
      setNotice(out.created
        ? `Expense filed — total ${money(out.expense.total)}, pending review.`
        : "Today's report updated.");
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Submit failed"); }
    finally { setBusy(false); }
  };

  const attach = async (expenseId: string, file: File | undefined) => {
    if (!file) return;
    setUploading(expenseId); setError(null);
    try {
      await uploadReceipt(token, expenseId, file);
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed"); }
    finally { setUploading(null); }
  };

  const open = async (receiptId: string, name: string) => {
    try {
      const url = await openReceipt(token, receiptId);
      window.open(url, "_blank", "noopener");
    } catch (e) { setError(e instanceof Error ? e.message : `Cannot open ${name}`); }
  };

  const set = (k: keyof ExpenseInput, v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="stack gap-16">
      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">The trip</p><h3>Where you went</h3></div>
        </div>
        <div className="form-grid">
          <Field label="Date" required>
            <input type="date" className="input" value={form.day} max={today} onChange={(e) => set("day", e.target.value)} />
          </Field>
          <Field label="Dealer visited" required>
            <input className="input" value={form.dealerName} onChange={(e) => set("dealerName", e.target.value)} placeholder="Mill / client" autoCapitalize="words" />
          </Field>
          <Field label="Starting place" required>
            <input className="input" value={form.fromPlace} onChange={(e) => set("fromPlace", e.target.value)} placeholder="e.g. Peenya" autoCapitalize="words" />
          </Field>
          <Field label="Destination" required>
            <input className="input" value={form.toPlace} onChange={(e) => set("toPlace", e.target.value)} placeholder="e.g. Hosur" autoCapitalize="words" />
          </Field>
        </div>
      </Card>

      <Card className="form-card">
        <div className="form-card-head">
          <div><p className="eyebrow">The spend</p><h3>Fares & stay</h3></div>
        </div>
        <div className="money-list">
          {HEADS.map((head) => {
            const Icon = head.icon;
            return (
              <label key={head.key} className="money-row">
                <span className="money-icon"><Icon size={17} /></span>
                <span className="money-label">{head.label}{head.hint ? <small>{head.hint}</small> : null}</span>
                <span className="money-input">
                  <span>₹</span>
                  <input
                    className="input"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={String(form[head.key] ?? "")}
                    onChange={(e) => set(head.key, e.target.value)}
                  />
                </span>
              </label>
            );
          })}
        </div>
      </Card>

      <div className="total-card">
        <div>
          <p className="eyebrow">Total expense</p>
          <strong>{money(total)}</strong>
          <small>The server re-totals paise on submit.</small>
        </div>
        <span className="total-icon"><Wallet size={22} /></span>
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}
      <Button size="lg" className="btn-block" loading={busy} onClick={() => void submit()} icon={<Check size={18} />}>
        {busy ? "Filing…" : "Submit daily expense"}
      </Button>

      <ExpenseHistoryCard history={history} uploading={uploading} onAttach={(id, file) => void attach(id, file)} onOpen={(id, name) => void open(id, name)} />
    </div>
  );
}
