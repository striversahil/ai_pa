"use client";

// crm/CashImportDialog.tsx — book a pasted Tally/Excel expense sheet onto the
// dispatch cash ledger. Reuses the Debtors Tracker paste flow (copy in Excel →
// paste → preview → one import), the shared Modal and the domain api. The
// preview runs the FRONTEND mirror parser (./cash-import), so it shows exactly
// what the backend will book; the server re-parses the same text and stays
// authoritative (MIRROR: founder-os_backend/src/automations/accounts/cash-import.ts).
import { useMemo, useState } from "react";
import Modal from "@/components/Modal";
import { istToday } from "@/lib/calendar";
import { inr } from "@/lib/format";
import { CASH_IMPORT_MAX_ROWS, cashEntryFor, parseCashSheet } from "./cash-import";
import { crmApi } from "./api";
import type { CashImportResult } from "./types";

// The sheet's columns, in the order the floor copies them out of Excel.
const SHEET_COLUMNS = ["PARTY NAME", "INVOICE NUM", "TRANSPORTER NAME", "JHALI CHARGE", "BILTY CHARGE", "OTHER CHARGES", "SUB TOTAL"];

const dayValid = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day);

export default function CashImportDialog({ onClose, onDone }: {
  onClose: () => void;
  onDone: (result: CashImportResult) => void;
}) {
  const [text, setText] = useState("");
  const [day, setDay] = useState(istToday());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const preview = useMemo(() => parseCashSheet(text), [text]);
  const rows = preview.rows;
  const overCap = rows.length > CASH_IMPORT_MAX_ROWS;
  const canSubmit = rows.length > 0 && !preview.problem && !overCap && dayValid(day) && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    try {
      const result = await crmApi.importCash(text, day);
      onDone(result);
      onClose();
    } catch (e: any) {
      setErr(e?.message ?? "Import failed");
    } finally {
      setBusy(false);
    }
  };

  const shown = rows.slice(0, 8);

  return (
    <Modal
      title="Import expenses from Excel"
      subtitle="SUB TOTAL is the money booked; every other column is the description."
      onClose={onClose}
      wide
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
            Book on
            <input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-sm font-normal normal-case tracking-normal text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
          <div className="min-w-0 flex-1 text-[11px] leading-relaxed text-zinc-500">
            <span className="font-bold">Columns:</span> {SHEET_COLUMNS.join(" · ")}
            <br />Charge heads describe the expense — the only figure booked is the sheet's own SUB TOTAL.
          </div>
        </div>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          spellCheck={false}
          placeholder="Paste the sheet exactly as copied from Excel, header row included…"
          className="w-full resize-y rounded-xl border border-zinc-300 bg-white p-3 font-mono text-[11px] leading-relaxed text-zinc-800 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        />

        {err && (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">{err}</div>
        )}
        {preview.problem && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{preview.problem}</div>
        )}

        {rows.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="font-bold text-zinc-800 dark:text-zinc-100">
              {rows.length} {rows.length === 1 ? "expense" : "expenses"} · {inr(preview.total)}
            </span>
            {preview.mode === "positional" && <span className="text-zinc-500">no header row — read as 7 columns</span>}
            {preview.skipped.length > 0 && <span className="text-amber-600 dark:text-amber-400">· {preview.skipped.length} skipped</span>}
          </div>
        )}

        {shown.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-zinc-50 text-[10px] uppercase tracking-wider text-zinc-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-2.5 py-1.5 font-bold">Party</th>
                  <th className="px-2.5 py-1.5 font-bold">Invoice</th>
                  <th className="px-2.5 py-1.5 font-bold">Description</th>
                  <th className="px-2.5 py-1.5 text-right font-bold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const draft = cashEntryFor(row, day);
                  return (
                    <tr key={row.line} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="px-2.5 py-1.5 font-semibold text-zinc-800 dark:text-zinc-200">{row.party || "—"}</td>
                      <td className="px-2.5 py-1.5 text-zinc-600 dark:text-zinc-400">{row.invoice || "—"}</td>
                      <td className="px-2.5 py-1.5 text-zinc-600 dark:text-zinc-400">
                        {draft.purpose || "—"}
                        {draft.note && <span className="block text-[10px] text-zinc-400">{draft.note}</span>}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-bold text-zinc-900 dark:text-white">{inr(draft.amount)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length > shown.length && (
              <div className="border-t border-zinc-100 px-2.5 py-1.5 text-[10px] text-zinc-500 dark:border-zinc-800">
                +{rows.length - shown.length} more
              </div>
            )}
          </div>
        )}

        {preview.skipped.length > 0 && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
            <div className="font-bold">Skipped — never booked</div>
            {preview.skipped.slice(0, 6).map((s) => (
              <div key={`${s.line}-${s.reason}`}>Line {s.line}: {s.reason}</div>
            ))}
            {preview.skipped.length > 6 && <div>+{preview.skipped.length - 6} more</div>}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
          <div className="flex-1 text-[10px] text-zinc-500">
            Rows identical to something already booked on that day are skipped, so a re-paste never double-books.
          </div>
          <button onClick={onClose} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!canSubmit}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Booking…" : `Book ${rows.length || ""} ${rows.length === 1 ? "expense" : "expenses"}${rows.length ? ` · ${inr(preview.total)}` : ""}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
