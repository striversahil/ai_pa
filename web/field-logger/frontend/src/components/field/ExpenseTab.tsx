// ExpenseTab — one daily expense report.
//
// Four heads, server-computed total, per-head receipt proofs (attach proof
// under each head, matching the expense form). The total shown here is
// display-only: the server re-totals paise on submit.
import { useEffect, useState } from "react";
import {
  fetchMyExpenses, openReceipt, submitExpense, uploadReceipt,
  type ExpenseInput, type FieldExpense,
} from "../../lib/api";

function num(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

const HEADS = [
  { key: "localFares", label: "Local fares", emoji: "🚕" },
  { key: "stationFares", label: "Station fares (Metro/Bus)", emoji: "🚆" },
  { key: "hotelStay", label: "Hotel stay", emoji: "🏨" },
  { key: "outstationMeal", label: "Outstation meal", emoji: "🍽️" },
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
        ? `Expense filed — total ₹${out.expense.total.toFixed(2)}, pending review.`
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
    <div style={{ display: "grid", gap: "0.75rem" }}>
      <div>
        <label className="fl-label">📅 Date *</label>
        <input type="date" className="fl-input" value={form.day} max={today} onChange={(e) => set("day", e.target.value)} />
      </div>
      <div>
        <label className="fl-label">🤝 Dealer visited *</label>
        <input className="fl-input" value={form.dealerName} onChange={(e) => set("dealerName", e.target.value)} placeholder="Mill / client" />
      </div>
      <div className="fl-grid2">
        <div>
          <label className="fl-label">📍 Starting place *</label>
          <input className="fl-input" value={form.fromPlace} onChange={(e) => set("fromPlace", e.target.value)} placeholder="Enter start location" />
        </div>
        <div>
          <label className="fl-label">🏁 Destination *</label>
          <input className="fl-input" value={form.toPlace} onChange={(e) => set("toPlace", e.target.value)} placeholder="Enter destination" />
        </div>
      </div>

      {HEADS.map((h) => (
        <div key={h.key}>
          <label className="fl-label">{h.emoji} {h.label} *</label>
          <input className="fl-input" inputMode="decimal" placeholder="₹0"
            value={String(form[h.key] ?? "")} onChange={(e) => set(h.key, e.target.value)} />
        </div>
      ))}

      <div className="fl-total">
        <span>💰 Total expense</span>
        <span>₹{total.toFixed(2)}</span>
      </div>

      {error && <p className="fl-error">{error}</p>}
      {notice && <p className="fl-ok">{notice}</p>}
      <button type="button" className="fl-btn" disabled={busy} onClick={() => void submit()}>
        {busy ? "Filing…" : "Submit daily expense"}
      </button>

      {history.length > 0 && (
        <div>
          <p className="fl-section-title">My expenses</p>
          <ul className="fl-list">
            {history.slice(0, 10).map((h) => (
              <li key={h.id} className="fl-card">
                <div className="fl-row">
                  <b>{h.day}</b>
                  <span className="fl-meta" style={{ textTransform: "uppercase", fontWeight: 800 }}>{h.status}</span>
                  <b>₹{Number(h.total).toFixed(2)}</b>
                </div>
                <p className="fl-meta">{h.fromPlace} → {h.toPlace} · {h.dealerName}</p>
                <p className="fl-meta">
                  🚕 ₹{Number(h.localFares).toFixed(2)} · 🚆 ₹{Number(h.stationFares).toFixed(2)} · 🏨 ₹{Number(h.hotelStay).toFixed(2)} · 🍽️ ₹{Number(h.outstationMeal).toFixed(2)}
                </p>
                {h.reviewNote && <p className="fl-meta"><i>Review: {h.reviewNote}</i></p>}
                {h.receipts.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem", marginTop: "0.25rem" }}>
                    {h.receipts.map((r) => (
                      <button type="button" key={r.id} onClick={() => void open(r.id, r.name)} className="fl-chip">
                        🧾 {r.name}
                      </button>
                    ))}
                  </div>
                )}
                {h.status === "pending" && (
                  <label style={{ display: "block", marginTop: "0.25rem", fontSize: "0.7rem", fontWeight: 800, color: "#4f46e5", cursor: "pointer" }}>
                    {uploading === h.id ? "Uploading…" : "+ Attach proof"}
                    <input type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.webp"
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
