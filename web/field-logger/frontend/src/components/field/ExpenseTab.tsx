// ExpenseTab — one daily expense report.
//
// Heads: Fares (local + station merged), Hotel stay, Outstation meal. Every
// head with a non-zero amount requires at least one proof; multiple proofs per
// head are allowed. The report is saved as a draft, proofs upload per head,
// then the server validates and moves it to pending review.
import { useEffect, useState } from "react";
import { Car, Check, Hotel, Paperclip, UtensilsCrossed, Wallet, X } from "lucide-react";
import {
  fetchMyExpenses, finalizeExpense, openReceipt, submitExpense, uploadReceipt,
  type ExpenseInput, type FieldExpense,
} from "../../lib/api";
import { getBestEffortFix } from "../../lib/geo";
import { money } from "../../lib/format";
import { Button, Card, Field, Notice } from "../UI";
import ExpenseHistoryCard from "./ExpenseHistoryCard";

function num(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

const HEADS = [
  { key: "fares", head: "fares", label: "Fares", hint: "Local + station (auto, cab, bus, metro)", icon: Car },
  { key: "hotelStay", head: "hotel", label: "Hotel stay", hint: "", icon: Hotel },
  { key: "outstationMeal", head: "meal", label: "Outstation meal", hint: "", icon: UtensilsCrossed },
] as const;

type HeadKey = "fares" | "hotel" | "meal";
const EMPTY_PROOFS: Record<HeadKey, File[]> = { fares: [], hotel: [], meal: [] };

export default function ExpenseTab({ token, today }: { token: string; today: string }) {
  const [form, setForm] = useState<ExpenseInput>({
    day: today, fromPlace: "", toPlace: "", dealerName: "",
    fares: "", hotelStay: "", outstationMeal: "",
  });
  const [proofs, setProofs] = useState<Record<HeadKey, File[]>>({ ...EMPTY_PROOFS });
  const [history, setHistory] = useState<FieldExpense[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [finalizing, setFinalizing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const refresh = () => {
    fetchMyExpenses(token).then(
      (out) => setHistory(out.rows ?? []),
      () => undefined,
    );
  };
  useEffect(refresh, [token]);

  const total = (["fares", "hotelStay", "outstationMeal"] as const)
    .map((k) => num(String(form[k] ?? "")))
    .reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
  const amountsValid = (["fares", "hotelStay", "outstationMeal"] as const)
    .every((k) => Number.isFinite(num(String(form[k] ?? ""))));

  const setProofFiles = (head: HeadKey, files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    setProofs((prev) => ({ ...prev, [head]: [...prev[head], ...list] }));
    setError(null);
  };
  const removeProofFile = (head: HeadKey, index: number) => {
    setProofs((prev) => ({ ...prev, [head]: prev[head].filter((_, i) => i !== index) }));
  };

  const submit = async () => {
    if (!form.fromPlace.trim() || !form.toPlace.trim() || !form.dealerName.trim()) {
      setError("Starting place, destination and dealer are required");
      return;
    }
    if (!amountsValid) { setError("Amounts must be non-negative numbers"); return; }
    for (const row of HEADS) {
      const amount = num(String(form[row.key] ?? ""));
      if (Number.isFinite(amount) && amount > 0 && proofs[row.head].length === 0) {
        setError(`${row.label}: add at least one proof for this expense`);
        return;
      }
    }
    setBusy(true); setError(null); setNotice("");
    try {
      const fix = await getBestEffortFix(8000).catch(() => null);
      const draft = await submitExpense(token, {
        ...form,
        ...(fix ? { lat: fix.lat, lon: fix.lon } : {}),
      });
      for (const row of HEADS) {
        for (const file of proofs[row.head]) {
          await uploadReceipt(token, draft.expense.id, row.head, file);
        }
      }
      const out = await finalizeExpense(token, draft.expense.id);
      setNotice(`Expense filed — total ${money(out.expense.total)}, pending review.`);
      setProofs({ ...EMPTY_PROOFS });
      setForm((f) => ({ ...f, fromPlace: "", toPlace: "", dealerName: "", fares: "", hotelStay: "", outstationMeal: "" }));
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Submit failed");
      refresh();
    } finally { setBusy(false); }
  };

  const attach = async (expenseId: string, head: HeadKey, files: File[]) => {
    if (!files.length) return;
    setUploading(expenseId); setError(null);
    try {
      for (const file of files) await uploadReceipt(token, expenseId, head, file);
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed"); }
    finally { setUploading(null); }
  };

  const finalize = async (expenseId: string) => {
    setFinalizing(expenseId); setError(null);
    try {
      await finalizeExpense(token, expenseId);
      setNotice("Expense submitted for review.");
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not submit"); }
    finally { setFinalizing(null); }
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
          <div><p className="eyebrow">The spend</p><h3>Fares, stay &amp; meals</h3></div>
        </div>
        <div className="money-list">
          {HEADS.map((row) => {
            const Icon = row.icon;
            const amount = num(String(form[row.key] ?? ""));
            const needsProof = Number.isFinite(amount) && amount > 0;
            const files = proofs[row.head];
            return (
              <div key={row.key} className="money-row" style={{ flexWrap: "wrap" }}>
                <span className="money-icon"><Icon size={17} /></span>
                <span className="money-label">{row.label}{row.hint ? <small>{row.hint}</small> : null}</span>
                <span className="money-input">
                  <span>₹</span>
                  <input
                    className="input"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={String(form[row.key] ?? "")}
                    onChange={(e) => set(row.key, e.target.value)}
                  />
                </span>
                <div style={{ flexBasis: "100%", paddingLeft: 42, marginTop: 6 }}>
                  <label className="chip-btn upload-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Paperclip size={12} /> {files.length ? `Add more proof (${files.length})` : "Add proof"}
                    <input
                      type="file"
                      hidden
                      multiple
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      onChange={(e) => { setProofFiles(row.head, e.target.files); e.target.value = ""; }}
                    />
                  </label>
                  {needsProof && files.length === 0 && (
                    <span className="muted" style={{ marginLeft: 8, fontSize: 10.5, color: "var(--danger, #b42318)" }}>
                      Proof required
                    </span>
                  )}
                  {files.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                      {files.map((file, index) => (
                        <span key={`${file.name}-${index}`} className="record-chip" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          {file.name}
                          <button type="button" onClick={() => removeProofFile(row.head, index)} aria-label={`Remove ${file.name}`}
                            style={{ border: 0, background: "transparent", cursor: "pointer", padding: 0, display: "inline-flex" }}>
                            <X size={11} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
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

      <ExpenseHistoryCard
        history={history}
        uploading={uploading}
        finalizing={finalizing}
        onAttach={(id, head, files) => void attach(id, head, files)}
        onFinalize={(id) => void finalize(id)}
        onOpen={(id, name) => void open(id, name)}
      />
    </div>
  );
}
