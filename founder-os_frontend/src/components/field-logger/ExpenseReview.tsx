"use client";

// ExpenseReview — the Sales Dashboard review queue for daily field expenses.
//
// Same region scoping as pairing: sales head sees every region, a team lead
// sees their own. Approve, or reject with a note the staffer can see.
// Receipts open through the session-gated console URL.
import { useEffect, useState } from "react";
import { Button, ConfirmDialog } from "@/components/ui";
import { useLiveQuery } from "@/hooks/useLiveData";
import type { SalesRegionsData } from "@/sales/regions";
import {
  fetchConsoleExpenses, reviewConsoleExpense, type FieldExpense,
} from "@/field-logger/api";

const HEAD_LABELS: Record<string, string> = { fares: "Fares", hotel: "Hotel stay", meal: "Outstation meal" };

export default function ExpenseReview({ regions }: { regions: SalesRegionsData }) {
  const active = regions.regions.filter((r) => r.active);
  const [region, setRegion] = useState(active[0]?.code ?? "");
  const [status, setStatus] = useState("pending");
  const [rejecting, setRejecting] = useState<FieldExpense | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useLiveQuery(
    () => fetchConsoleExpenses({ region, status }),
    { events: ["human-resources", "telecalling"], deps: [region, status], pollMs: 60000 },
  );

  useEffect(() => {
    if (!region && active[0]) setRegion(active[0].code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region]);

  const decide = async (expense: FieldExpense, action: "approve" | "reject") => {
    if (action === "reject" && !note.trim()) { setError("A reject needs a note the staffer can see"); return; }
    setBusy(true); setError(null);
    try {
      await reviewConsoleExpense(expense.id, action, note.trim() || undefined);
      setRejecting(null); setNote(""); list.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Review failed"); }
    finally { setBusy(false); }
  };

  const rows = list.data?.rows ?? [];

  return (
    <section className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold">Field expense review</h4>
          <p className="mt-0.5 text-[11px] text-zinc-500">One report per staffer per day. Totals are server-computed — review the heads, not the math.</p>
        </div>
        <div className="flex gap-1.5">
          <select value={region} onChange={(e) => setRegion(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs font-semibold dark:border-zinc-700 dark:bg-zinc-950">
            {regions.regions.map((r) => <option key={r.code} value={r.code}>{r.code}{r.active ? "" : " · off"}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs font-semibold dark:border-zinc-700 dark:bg-zinc-950">
            {["pending", "approved", "rejected"].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      {error && <p className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-2 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p>}

      {list.loading && !list.data ? (
        <p className="py-6 text-center text-xs text-zinc-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-xs text-zinc-500">No {status} expenses in {region}.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((e) => (
            <li key={e.id} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b className="text-sm">{e.day} · {e.city}</b>
                <b className="text-sm">₹{Number(e.total).toFixed(2)}</b>
              </div>
              <p className="mt-0.5 text-[11px] text-zinc-500">{e.fromPlace} → {e.toPlace} · {e.dealerName}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                Fares ₹{Number(e.fares).toFixed(2)} · Hotel ₹{Number(e.hotelStay).toFixed(2)} · Meal ₹{Number(e.outstationMeal).toFixed(2)}
              </p>
              {e.receipts.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {e.receipts.map((r) => (
                    <a key={r.id} href={`/api/sales/field/receipts/${encodeURIComponent(r.id)}`} target="_blank" rel="noopener noreferrer"
                      className="rounded-full border border-zinc-300 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
                      🧾 {HEAD_LABELS[r.head] ?? r.head ?? "Proof"}: {r.name}
                    </a>
                  ))}
                </div>
              )}
              {e.status === "pending" ? (
                <div className="mt-2 flex gap-1.5">
                  <Button size="sm" disabled={busy} onClick={() => void decide(e, "approve")}>Approve</Button>
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => { setRejecting(e); setNote(""); }}>Reject</Button>
                </div>
              ) : (
                <p className="mt-1 text-[11px] text-zinc-500">
                  {e.status} {e.reviewedByName ? `· by ${e.reviewedByName}` : ""}{e.reviewNote ? ` · “${e.reviewNote}”` : ""}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={!!rejecting}
        title="Reject this expense?"
        confirmLabel="Reject"
        onCancel={() => { setRejecting(null); setNote(""); }}
        onConfirm={() => rejecting && void decide(rejecting, "reject")}
        message={
          <>
            A reject needs a note the staffer can see.
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="What is wrong with this report?"
              className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </>
        }
      />
    </section>
  );
}
