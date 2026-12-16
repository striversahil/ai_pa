"use client";

// Sales Controller → Quote numbering (2026-12-09; monthly EST series
// 2026-12-16). Quotes carry their own monthly series EST-YYMMNNNN
// (worker/routes/core-quotes-admin.ts); the cards are the same
// SeriesNumberingCards the enquiry series uses.
import { useCallback, useEffect, useState } from "react";
import { useLiveEvent } from "@/hooks/useLiveData";
import { fetchQuoteNumbering, rebaseQuoteNumbers, setNextQuoteNumber, type QuoteNumberingDay } from "@/core-quote/api";
import { SeriesNumberingCards } from "./SeriesNumberingCards";

export function QuotationNumberingSection() {
  const [data, setData] = useState<QuoteNumberingDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData(await fetchQuoteNumbering()); setError(null); }
    catch (e: any) { setError(e?.message ?? "Could not load quotation numbering"); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveEvent((e) => { if (e.type === "core-quotes") void load(); });

  const run = async (fn: () => Promise<string>) => {
    setBusy(true); setNote(null);
    try { setNote(await fn()); setError(null); }
    catch (e: any) { setError(e?.message ?? "Action failed"); }
    finally { setBusy(false); await load(); }
  };

  return (
    <section className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div>
        <h3 className="mb-1 text-lg font-bold">🧾 Quote numbering</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Every quote is numbered <span className="font-mono font-semibold">EST-YYMMNNNN</span> from its own series that restarts each IST month. Set what comes next, or re-base this month&apos;s running series.
        </p>
      </div>
      {error && <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-600 dark:text-rose-300">{error}</p>}
      {note && !error && <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-600 dark:text-emerald-300">{note}</p>}
      {!data && !error && <p className="text-xs text-zinc-500">Loading numbering…</p>}
      {data && (
        <SeriesNumberingCards
          noun="quotation"
          nounPlural="quotations"
          counter={data.counter}
          next={data.next}
          series={data.today.map((r) => ({ id: r.id, label: r.quoteNo }))}
          busy={busy}
          run={run}
          onSetNext={setNextQuoteNumber}
          onRebase={rebaseQuoteNumbers}
        />
      )}
    </section>
  );
}
