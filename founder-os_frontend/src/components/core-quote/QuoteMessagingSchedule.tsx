"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Button } from "@/components/ui";
import { useLiveQuery } from "@/hooks/useLiveData";
import { getTiming, setTiming } from "@/integrations/messaging";

const TITLES: Record<string, string> = {
  quotation: "Quotation delivery",
  followup: "Quote follow-up",
};

function localInput(date: Date): string {
  const ist = new Date(date.getTime() + 5.5 * 3600000);
  return ist.toISOString().slice(0, 16);
}

function defaultAt(days = 1): string {
  return localInput(new Date(Date.now() + days * 86400000));
}

export default function QuoteMessagingSchedule({ quoteId, status, canWrite }: {
  quoteId: string; status: string; canWrite: boolean;
}) {
  const query = useLiveQuery(useCallback(() => getTiming(quoteId), [quoteId]), {
    events: ["integrations", "core-quotes", "data-changed"], deps: [quoteId],
  });
  const [kind, setKind] = useState<"quotation" | "followup">("followup");
  const [mode, setMode] = useState<"default" | "pause" | "once" | "repeat">("default");
  const [at, setAt] = useState(defaultAt());
  const [days, setDays] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const schedules = query.data?.schedules || [];
  const current = useMemo(() => schedules.find((s) => s.kind === kind), [schedules, kind]);
  const editable = canWrite && status === "sent" && current && !["complete", "stopped", "sending", "uncertain"].includes(current.state);

  useEffect(() => {
    if (!current) return;
    setMode(current.state === "paused" ? "pause" : "default");
    setDays(current.days || 1);
    setAt(defaultAt(current.days || 1));
  }, [current?.kind, current?.state, current?.days, current?.version]);

  const submit = async () => {
    if (!current || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await setTiming(quoteId, { kind, mode, at, days, version: current.version });
      setMessage("Schedule updated.");
      query.setData({ ...(query.data as any), schedules: result.schedules });
    } catch (e: any) { setError(e?.message || "Could not update schedule"); }
    finally { setBusy(false); }
  };

  if (!query.data || !schedules.length) return null;
  return (
    <section className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-extrabold text-[var(--text-primary)]">Client messaging</h3>
          <p className="text-[10px] text-[var(--text-tertiary)]">Default schedule follows the owner’s template. You can only change timing.</p>
        </div>
        <Badge tone={query.data.needsPdf ? "warning" : "neutral"}>{query.data.needsPdf ? "Preparing quote PDF" : "Schedules"}</Badge>
      </div>
      <div className="mt-2 flex gap-1">
        {(["followup", "quotation"] as const).map((key) => {
          const row = schedules.find((s) => s.kind === key);
          if (!row) return null;
          return <button key={key} type="button" onClick={() => setKind(key)}
            className={`rounded-md px-2 py-1 text-[10px] font-bold ${kind === key ? "bg-[var(--color-brand-indigo)] text-white" : "bg-[var(--bg-input)] text-[var(--text-secondary)]"}`}>
            {TITLES[key]} · {row.state}
          </button>;
        })}
      </div>
      {current && <div className="mt-3 space-y-2">
        <div className="flex flex-wrap gap-2 text-[10px] text-[var(--text-secondary)]">
          <span>{current.sent}/{current.limit} sent</span>
          {current.due ? <span>Next: {new Date(current.due).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}</span> : null}
          {current.reason ? <span className="text-[var(--color-warning)]">{current.reason}</span> : null}
          {current.document ? <Badge tone="neutral">PDF attached</Badge> : null}
        </div>
        {!editable ? <p className="text-[10px] text-[var(--text-tertiary)]">This schedule can no longer be changed.</p> : <>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">Timing
              <select className="mt-1 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-xs" value={mode} disabled={busy}
                onChange={(e) => setMode(e.target.value as typeof mode)}>
                <option value="default">Use default schedule</option>
                <option value="once">Send once at</option>
                <option value="repeat">Repeat every N days</option>
                <option value="pause">Pause messaging</option>
              </select>
            </label>
            {kind === "followup" && mode === "repeat" ? <label className="block">Every N days
              <input className="mt-1 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-xs" type="number" min={1} max={90} value={days} disabled={busy}
                onChange={(e) => setDays(Number(e.target.value))} />
            </label> : null}
            {(mode === "once" || mode === "repeat") ? <label className="block">First send (IST)
              <input className="mt-1 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1.5 text-xs" type="datetime-local" value={at} disabled={busy}
                onChange={(e) => setAt(e.target.value)} />
            </label> : null}
          </div>
          <Button size="sm" disabled={busy} onClick={() => void submit()}>{busy ? "Saving…" : "Update schedule"}</Button>
        </>}
        {error ? <p className="text-[var(--color-danger)]">{error}</p> : null}
        {message ? <p className="text-[var(--color-success)]">{message}</p> : null}
      </div>}
    </section>
  );
}
