"use client";

// SeriesNumberingCards — the two Controller cards for a daily number series:
// "Next <noun> number" (point the counter) and "Running series today"
// (re-base today's rows oldest → newest, 8, 9, 10 → 2, 3, 4).
// Extracted verbatim from EnquiryNumberingSection (2026-12-09) so the
// Quotation series reuses it — the backend owns both rules.
import { useEffect, useState } from "react";

const BTN =
  "text-sm font-semibold rounded-lg px-4 py-2 disabled:opacity-50 bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700";
const BTN_DARK =
  "text-sm font-bold rounded-lg px-4 py-2 disabled:opacity-50 bg-zinc-800 dark:bg-zinc-200 text-white dark:text-zinc-900 hover:bg-zinc-700 dark:hover:bg-zinc-300";
const CARD =
  "rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950";

export function SeriesNumberingCards({
  noun, nounPlural, counter, next, series, busy, run, onSetNext, onRebase,
}: {
  noun: string;
  nounPlural: string;
  counter: number;
  next: number;
  series: Array<{ id: string; label: string }>;
  busy: boolean;
  /** Runs an action, shows its message, reloads (the section owns that state). */
  run: (fn: () => Promise<string>) => Promise<void>;
  onSetNext: (n: number) => Promise<{ next: number }>;
  onRebase: (n: number) => Promise<{ next: number; renumbered: number }>;
}) {
  const [nextInput, setNextInput] = useState("");
  const [startInput, setStartInput] = useState("");
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    setNextInput((prev) => (prev === "" ? String(next) : prev));
    setStartInput((prev) => (prev === "" ? String(next) : prev));
  }, [next]);

  const whole = (v: string) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1) throw new Error("Enter a whole number 1 or higher.");
    return n;
  };
  const saveNext = () =>
    run(async () => {
      const r = await onSetNext(whole(nextInput));
      setNextInput(String(r.next));
      return `The next ${noun} will be No ${r.next}.`;
    });
  const doRebase = () =>
    run(async () => {
      const r = await onRebase(whole(startInput));
      setConfirming(false);
      setStartInput(String(r.next));
      return r.renumbered === 0
        ? `No numbered ${nounPlural} yet today — the next one will be No ${r.next}.`
        : `Renumbered ${r.renumbered} ${r.renumbered === 1 ? noun : nounPlural} — the next one will be No ${r.next}.`;
    });

  const start = Number(startInput);
  const end = Number.isFinite(start) && series.length ? start + series.length - 1 : start;

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className={CARD + " space-y-2"}>
        <p className="text-sm font-semibold">Next {noun} number</p>
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          Today's sequence is at No {counter}; the next {noun} will be issued No {next}.
        </p>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={1}
            value={nextInput}
            onChange={(e) => setNextInput(e.target.value)}
            className="w-24 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
            aria-label={`Next ${noun} number`}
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
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Nothing numbered yet today — the next {noun} opens the series.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {series.map((r) => (
              <span key={r.id} className="rounded-full bg-zinc-200 px-2 py-0.5 text-[11px] font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                {r.label}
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
                {series.length ? `No ${start} … No ${end} on ${series.length} ${series.length === 1 ? noun : nounPlural}?` : `Next = No ${start}?`}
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
  );
}
