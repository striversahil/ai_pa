"use client";

// Sales Controller → Enquiry numbering & intake.
//
// Two founder asks (2026-12-03) live here:
// 1. integration leads must STOP landing in Sales Enquiries (the intake
//    switch — manual and field-staff enquiries are untouched);
// 2. the running daily series must be re-basable by hand, e.g. 8, 9, 10
//    becomes 2, 3, 4, instead of the number being decided automatically.
// The backend owns both (worker/routes/enquiries.ts); this panel is the
// console. Numbering restarts every IST day, so "running" = today's rows.
import { useCallback, useEffect, useState } from "react";
import { useLiveEvent } from "@/hooks/useLiveData";
import {
  fetchEnquiryNumbering,
  rebaseEnquiryNumbers,
  setIntegrationIntake,
  setNextEnquiryNumber,
  type EnquiryNumberingDay,
} from "@/enquiry/numbering";

const BTN =
  "text-sm font-semibold rounded-lg px-4 py-2 disabled:opacity-50 bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700";
const BTN_DARK =
  "text-sm font-bold rounded-lg px-4 py-2 disabled:opacity-50 bg-zinc-800 dark:bg-zinc-200 text-white dark:text-zinc-900 hover:bg-zinc-700 dark:hover:bg-zinc-300";
const CARD =
  "rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950";

function hhmm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
}

export function EnquiryNumberingSection() {
  const [data, setData] = useState<EnquiryNumberingDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nextInput, setNextInput] = useState("");
  const [startInput, setStartInput] = useState("");
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await fetchEnquiryNumbering();
      setData(d);
      setError(null);
      setNextInput((prev) => (prev === "" ? String(d.next) : prev));
      setStartInput((prev) => (prev === "" ? String(d.next) : prev));
    } catch (e: any) {
      setError(e?.message ?? "Could not load enquiry numbering");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  // Another desk created/renumbered, or someone flipped the intake switch.
  useLiveEvent((e) => {
    if (e.type === "enquiries" || e.type === "settings") void load();
  });

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setNote(null);
    try {
      const msg = await fn();
      setNote(msg);
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Action failed");
    } finally {
      setBusy(false);
      await load();
    }
  };

  const saveNext = () =>
    run(async () => {
      const n = Number(nextInput);
      if (!Number.isInteger(n) || n < 1) throw new Error("Enter a whole number 1 or higher.");
      const r = await setNextEnquiryNumber(n);
      setNextInput(String(r.next));
      return `The next enquiry will be No ${r.next}.`;
    });

  const doRebase = () =>
    run(async () => {
      const n = Number(startInput);
      if (!Number.isInteger(n) || n < 1) throw new Error("Enter a whole number 1 or higher.");
      const r = await rebaseEnquiryNumbers(n);
      setConfirming(false);
      setStartInput(String(r.next));
      return r.renumbered === 0
        ? `No numbered enquiries yet today — the next one will be No ${r.next}.`
        : `Renumbered ${r.renumbered} enquir${r.renumbered === 1 ? "y" : "ies"} — the next one will be No ${r.next}.`;
    });

  const toggleIntake = () =>
    run(async () => {
      const value = data?.intake === "on" ? "off" : "on";
      await setIntegrationIntake(value);
      return value === "on"
        ? "Integration lead intake resumed — new submissions become enquiries again."
        : "Integration lead intake paused — new submission is staged and skipped, nothing is created.";
    });

  const series = data?.today ?? [];
  const start = Number(startInput);
  const end = Number.isFinite(start) && series.length ? start + series.length - 1 : start;

  return (
    <section className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <h3 className="mb-1 text-lg font-bold">🔢 Enquiry numbering &amp; intake</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Every new enquiry is stamped <span className="font-semibold">Enquiry No N - DD MON source</span> from one series that restarts each IST day. Set what comes next, or re-base the running series (8, 9, 10 → 2, 3, 4). Integration leads enter only while intake is running.
        </p>
      </div>

      {error && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-600 dark:text-rose-300">{error}</p>
      )}
      {note && !error && (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-600 dark:text-emerald-300">{note}</p>
      )}
      {!data && !error && <p className="text-xs text-zinc-500">Loading numbering…</p>}

      {data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
            <div>
              <p className="text-sm font-semibold">
                Integration lead intake —{" "}
                <span className={data.intake === "off" ? "text-amber-500" : "text-emerald-500"}>
                  {data.intake === "off" ? "paused" : "running"}
                </span>
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Paused: a webhook/portal/form submission is staged and skipped — no enquiry is created. Enquiries you add here and field-staff leads are never affected.
              </p>
            </div>
            <button type="button" onClick={() => void toggleIntake()} disabled={busy} className={data.intake === "off" ? BTN_DARK : BTN}>
              {data.intake === "off" ? "Resume intake" : "Pause intake"}
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className={CARD + " space-y-2"}>
              <p className="text-sm font-semibold">Next enquiry number</p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Today's sequence is at No {data.counter}; the next enquiry will be issued No {data.next}.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  value={nextInput}
                  onChange={(e) => setNextInput(e.target.value)}
                  className="w-24 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                  aria-label="Next enquiry number"
                />
                <button type="button" onClick={() => void saveNext()} disabled={busy} className={BTN_DARK}>
                  Set next
                </button>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                A number already used today is refused — use renumber below to re-base the running series.
              </p>
            </div>

            <div className={CARD + " space-y-2"}>
              <p className="text-sm font-semibold">Running series today</p>
              {series.length === 0 ? (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Nothing numbered yet today — the next enquiry opens the series.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {series.map((r) => (
                    <span key={r.id} className="rounded-full bg-zinc-200 px-2 py-0.5 text-[11px] font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      No {r.dailyNo} · {r.source} · {hhmm(r.createdAt)}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Renumber from</span>
                <input
                  type="number"
                  min={1}
                  value={startInput}
                  onChange={(e) => { setStartInput(e.target.value); setConfirming(false); }}
                  className="w-20 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                  aria-label="Renumber running series starting at"
                />
                {!confirming ? (
                  <button type="button" onClick={() => setConfirming(true)} disabled={busy} className={BTN}>
                    Renumber running
                  </button>
                ) : (
                  <>
                    <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      {series.length ? `No ${start} … No ${end} on ${series.length} enquir${series.length === 1 ? "y" : "ies"}?` : `Next = No ${start}?`}
                    </span>
                    <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={BTN}>Cancel</button>
                    <button type="button" onClick={() => void doRebase()} disabled={busy} className="text-sm font-bold rounded-lg bg-rose-600 px-4 py-2 text-white hover:bg-rose-500 disabled:opacity-50">
                      Apply
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}