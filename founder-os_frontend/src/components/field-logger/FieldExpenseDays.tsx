"use client";

// FieldExpenseDays — day-wise field expense monitor shared by the Field Staff
// dashboard and the Sales Controller review queue. Filters by region + date
// range, groups reports by day, shows each head breakdown and opens proof
// images in the shared Lightbox.
import { useMemo, useState } from "react";
import { Button, ConfirmDialog } from "@/components/ui";
import Lightbox from "@/components/Lightbox";
import { useLiveQuery } from "@/hooks/useLiveData";
import {
  fetchConsoleExpenses, reviewConsoleExpense, type ExpenseReceipt, type FieldExpense,
} from "@/field-logger/api";
import { fmtDayYear } from "@/lib/format";

const HEAD_LABELS: Record<string, string> = { fares: "Fares", hotel: "Hotel stay", meal: "Outstation meal" };
const HEAD_ORDER = ["fares", "hotel", "meal"];

function isoDay(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function receiptUrl(id: string): string {
  return `/api/sales/field/receipts/${encodeURIComponent(id)}`;
}

function isImage(r: ExpenseReceipt): boolean {
  return /^image\//i.test(String(r.mime ?? ""));
}

function money(value: number): string {
  return `₹${Number(value || 0).toFixed(2)}`;
}

function StatusBadge({ status }: { status: string }) {
  const tone = status === "approved"
    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
    : status === "rejected"
      ? "bg-rose-500/10 text-rose-700 dark:text-rose-400"
      : status === "draft"
        ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
        : "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300";
  return (
    <span className={`rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide ${tone}`}>
      {status === "draft" ? "Proof pending" : status}
    </span>
  );
}

export default function FieldExpenseDays({
  region,
  regions,
  onRegionChange,
  title = "Daily field expenses",
  defaultStatus = "all",
}: {
  region: string;
  regions?: Array<{ code: string; active?: boolean }>;
  onRegionChange?: (code: string) => void;
  title?: string;
  defaultStatus?: string;
}) {
  const [from, setFrom] = useState(() => isoDay(-6));
  const [to, setTo] = useState(() => isoDay(0));
  const [status, setStatus] = useState(defaultStatus);
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  const [rejecting, setRejecting] = useState<FieldExpense | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useLiveQuery(
    () => fetchConsoleExpenses({
      region,
      status: status === "all" ? undefined : status,
      from: from || undefined,
      to: to || undefined,
      limit: 100,
    }),
    { events: ["human-resources", "telecalling"], deps: [region, status, from, to], pollMs: 60000 },
  );

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;

  const byDay = useMemo(() => {
    const map = new Map<string, FieldExpense[]>();
    for (const row of rows) {
      const list = map.get(row.day) ?? [];
      list.push(row);
      map.set(row.day, list);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows]);

  const decide = async (expense: FieldExpense, action: "approve" | "reject") => {
    if (action === "reject" && !note.trim()) { setError("A reject needs a note the staffer can see"); return; }
    setBusy(true); setError(null);
    try {
      await reviewConsoleExpense(expense.id, action, note.trim() || undefined);
      setRejecting(null); setNote(""); list.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Review failed"); }
    finally { setBusy(false); }
  };

  return (
    <section className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-200 bg-zinc-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
        <div>
          <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">{title}</h3>
          <p className="mt-0.5 text-[10px] text-zinc-500">Day-wise totals, head split and attached proofs.</p>
        </div>
        <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">
          {total} report{total === 1 ? "" : "s"}
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-2 border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
        {regions && onRegionChange && (
          <label className="flex flex-col gap-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-500">
            Region
            <select
              value={region}
              onChange={(e) => onRegionChange(e.target.value)}
              className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[11px] font-semibold normal-case tracking-normal text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
            >
              {regions.map((r) => <option key={r.code} value={r.code}>{r.code}{r.active === false ? " · off" : ""}</option>)}
            </select>
          </label>
        )}
        <label className="flex flex-col gap-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-500">
          From
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-500">
          To
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          />
        </label>
        <label className="flex flex-col gap-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-500">
          Status
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-2 py-1 text-[11px] font-semibold normal-case tracking-normal text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
          >
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="draft">Draft</option>
          </select>
        </label>
        <button type="button" onClick={() => list.refresh()} className="ml-auto text-[10px] font-bold text-zinc-500 underline">
          Refresh
        </button>
      </div>

      {error && (
        <p className="mx-3 mt-2 rounded-lg border border-rose-500/30 bg-rose-500/5 px-2 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
      {total > rows.length && (
        <p className="px-3 pt-2 text-[10px] text-amber-600 dark:text-amber-400">
          Showing the latest {rows.length} of {total} reports — narrow the date range to see the rest.
        </p>
      )}

      {list.loading && !list.data ? (
        <p className="py-6 text-center text-xs text-zinc-500">Loading expenses…</p>
      ) : byDay.length === 0 ? (
        <p className="py-6 text-center text-xs text-zinc-500">No field expenses in this date range.</p>
      ) : (
        <div className="max-h-[26rem] space-y-3 overflow-y-auto p-3">
          {byDay.map(([day, dayRows]) => {
            const dayTotal = dayRows.reduce((sum, row) => sum + Number(row.total || 0), 0);
            const fares = dayRows.reduce((sum, row) => sum + Number(row.fares || 0), 0);
            const hotel = dayRows.reduce((sum, row) => sum + Number(row.hotelStay || 0), 0);
            const meal = dayRows.reduce((sum, row) => sum + Number(row.outstationMeal || 0), 0);
            return (
              <div key={day} className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-50/70 px-3 py-2 dark:bg-zinc-900/40">
                  <div>
                    <b className="text-xs text-zinc-800 dark:text-zinc-100">{fmtDayYear(day)}</b>
                    <p className="text-[10px] text-zinc-500">
                      {dayRows.length} report{dayRows.length === 1 ? "" : "s"} · Fares {money(fares)} · Hotel {money(hotel)} · Meal {money(meal)}
                    </p>
                  </div>
                  <b className="text-xs text-zinc-900 dark:text-zinc-100">{money(dayTotal)}</b>
                </div>
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {dayRows.map((e) => {
                    const imageReceipts = e.receipts.filter(isImage);
                    const images = imageReceipts.map((r) => receiptUrl(r.id));
                    const receiptsByHead = HEAD_ORDER.map((head) => ({
                      head,
                      items: e.receipts.filter((r) => (r.head || "") === head),
                    })).filter((group) => group.items.length > 0);
                    const otherProofs = e.receipts.filter((r) => !HEAD_ORDER.includes(r.head || ""));
                    return (
                      <li key={e.id} className="space-y-1.5 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <b className="text-xs text-zinc-800 dark:text-zinc-100">{e.memberName || e.memberId}</b>
                              <span className="text-[10px] text-zinc-500">{e.city} · {e.dealerName}</span>
                              <StatusBadge status={e.status} />
                            </div>
                            <p className="mt-0.5 text-[10px] text-zinc-500">{e.fromPlace} → {e.toPlace}</p>
                          </div>
                          <b className="text-xs text-zinc-900 dark:text-zinc-100">{money(e.total)}</b>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[9.5px] font-bold text-zinc-600 dark:text-zinc-300">Fares {money(e.fares)}</span>
                          <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[9.5px] font-bold text-zinc-600 dark:text-zinc-300">Hotel {money(e.hotelStay)}</span>
                          <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[9.5px] font-bold text-zinc-600 dark:text-zinc-300">Meal {money(e.outstationMeal)}</span>
                        </div>
                        {receiptsByHead.length > 0 && (
                          <div className="space-y-1 pt-0.5">
                            {receiptsByHead.map((group) => (
                              <div key={group.head} className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[9px] font-extrabold uppercase tracking-wider text-zinc-500">
                                  {HEAD_LABELS[group.head] ?? group.head}
                                </span>
                                {group.items.map((r) => {
                                  if (isImage(r)) {
                                    const idx = images.indexOf(receiptUrl(r.id));
                                    return (
                                      <button
                                        key={r.id}
                                        type="button"
                                        title={r.name}
                                        onClick={() => setLightbox({ images, index: Math.max(0, idx) })}
                                        className="cursor-zoom-in overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700"
                                      >
                                        <img src={receiptUrl(r.id)} alt={r.name} loading="lazy" decoding="async" className="h-11 w-11 object-cover" />
                                      </button>
                                    );
                                  }
                                  return (
                                    <a
                                      key={r.id}
                                      href={receiptUrl(r.id)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="rounded-full border border-zinc-300 px-2 py-0.5 text-[9.5px] font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                                    >
                                      📄 {r.name}
                                    </a>
                                  );
                                })}
                              </div>
                            ))}
                            {otherProofs.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[9px] font-extrabold uppercase tracking-wider text-zinc-500">Proof</span>
                                {otherProofs.map((r) => (
                                  <a key={r.id} href={receiptUrl(r.id)} target="_blank" rel="noopener noreferrer"
                                    className="rounded-full border border-zinc-300 px-2 py-0.5 text-[9.5px] font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
                                    🧾 {r.name}
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        {e.reviewNote && (
                          <p className="text-[10px] text-zinc-500">Review: {e.reviewedByName ? `${e.reviewedByName} · ` : ""}“{e.reviewNote}”</p>
                        )}
                        {e.status === "pending" ? (
                          <div className="flex gap-1.5 pt-0.5">
                            <Button size="sm" disabled={busy} onClick={() => void decide(e, "approve")}>Approve</Button>
                            <Button size="sm" variant="danger" disabled={busy} onClick={() => { setRejecting(e); setNote(""); }}>Reject</Button>
                          </div>
                        ) : e.status !== "draft" ? (
                          <p className="text-[10px] text-zinc-500">
                            {e.status}{e.reviewedByName ? ` · by ${e.reviewedByName}` : ""}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      {lightbox && (
        <Lightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          image={null}
          onClose={() => setLightbox(null)}
        />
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
