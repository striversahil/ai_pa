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
import { SeriesNumberingCards } from "./SeriesNumberingCards";

const BTN =
  "text-sm font-semibold rounded-lg px-4 py-2 disabled:opacity-50 bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700";
const BTN_DARK =
  "text-sm font-bold rounded-lg px-4 py-2 disabled:opacity-50 bg-zinc-800 dark:bg-zinc-200 text-white dark:text-zinc-900 hover:bg-zinc-700 dark:hover:bg-zinc-300";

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

  const load = useCallback(async () => {
    try {
      const d = await fetchEnquiryNumbering();
      setData(d);
      setError(null);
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

  const toggleIntake = () =>
    run(async () => {
      const value = data?.intake === "on" ? "off" : "on";
      await setIntegrationIntake(value);
      return value === "on"
        ? "Integration lead intake resumed — new submissions become enquiries again."
        : "Integration lead intake paused — new submission is staged and skipped, nothing is created.";
    });

  const series = (data?.today ?? []).map((r) => ({ id: r.id, label: `No ${r.dailyNo} · ${r.source} · ${hhmm(r.createdAt)}` }));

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

          <SeriesNumberingCards
            noun="enquiry"
            nounPlural="enquiries"
            counter={data.counter}
            next={data.next}
            series={series}
            busy={busy}
            run={run}
            onSetNext={setNextEnquiryNumber}
            onRebase={rebaseEnquiryNumbers}
          />
        </>
      )}
    </section>
  );
}