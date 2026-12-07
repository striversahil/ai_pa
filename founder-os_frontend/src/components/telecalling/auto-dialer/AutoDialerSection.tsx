"use client";

// Controller → Auto Dialer: pair phones to agents, watch them live, read the
// hourly report, and set timers, dispositions and break reasons. All reads
// refresh on the `device-calls` live event (phones sync after every call).
import { useCallback, useMemo, useState } from "react";
import { PhoneCall } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { ConfirmDialog } from "@/components/ui";
import { DIALER_EVENTS, dialerApi, inPaymentWindow, istToday, type CallSource } from "@/telecalling/dialer";
import { PairRequests, type AgentOption } from "./PairRequests";
import { LiveBoard } from "./LiveBoard";
import { HourlyReport } from "./HourlyReport";
import { DialerSettings } from "./DialerSettings";
import { AppDownload } from "./AppDownload";
import { Recordings } from "./Recordings";
import { Unreachable } from "./Unreachable";
import { DialerBatches } from "./DialerBatches";

type Pending = { kind: "reset" | "unpair" | "batch"; id: string; name: string } | null;

const CONFIRM_TITLE = { reset: "Reset", unpair: "Unpair", batch: "Remove batch" } as const;

export default function AutoDialerSection() {
  const [day, setDay] = useState(istToday());
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [wipeToday, setWipeToday] = useState(false);

  const opts = { events: DIALER_EVENTS };
  // One list for the pair modal AND the scheduled-break picker: sales seats plus
  // the sales head, who owns no seat and was therefore missing here (2026-12-07).
  const pairAgents = useLiveQuery(dialerApi.pairAgents, opts);
  const requests = useLiveQuery(dialerApi.pairRequests, { ...opts, pollMs: 15_000 });
  // Polled too: "offline" is the absence of syncs, which emits no event.
  const board = useLiveQuery(dialerApi.board, { ...opts, pollMs: 60_000 });
  const report = useLiveQuery(() => dialerApi.report(day), { ...opts, deps: [day] });
  const recordings = useLiveQuery(() => dialerApi.recordings(day), { ...opts, deps: [day] });
  const unreachable = useLiveQuery(() => dialerApi.unreachable(7), opts);
  const batches = useLiveQuery(() => dialerApi.batches(30), opts);
  const source = useLiveQuery(dialerApi.callSource, { events: ["telecalling"] });
  // New builds come from GitHub, not a live event; the server caches 5 min.
  const app = useLiveQuery(dialerApi.app, { ...opts, pollMs: 300_000 });

  const paired = useMemo(() => new Set((board.data?.agents ?? []).map((r) => r.telecallerId)), [board.data]);
  const agents: AgentOption[] = useMemo(
    () => (pairAgents.data?.agents ?? []).map((a) => ({ ...a, paired: paired.has(a.id) })),
    [pairAgents.data, paired],
  );

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); } catch (e: any) { setError(e?.message ?? "Request failed"); }
    requests.refresh(); board.refresh(); pairAgents.refresh();
  }, [requests, board, pairAgents]);

  const doConfirm = async () => {
    if (!confirm) return;
    setBusy(true);
    await run(() => (confirm.kind === "reset" ? dialerApi.reset(confirm.id, wipeToday)
      : confirm.kind === "batch" ? dialerApi.removeBatch(confirm.id) : dialerApi.revokeDevice(confirm.id)));
    report.refresh(); recordings.refresh(); batches.refresh();
    setBusy(false);
    setConfirm(null);
    setWipeToday(false);
  };

  const setSource = (mode: CallSource) => run(async () => { await dialerApi.setCallSource(mode); source.refresh(); });
  const config = board.data?.config ?? report.data?.config ?? null;

  return (
    <section className="space-y-5 rounded-xl border border-zinc-200 bg-zinc-50 p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-bold"><PhoneCall className="h-4 w-4 text-indigo-500" /> Auto Dialer</h3>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Pair agents&apos; phones, watch who is calling or on break, and set how the dialer behaves. Push leads to it from Customer push below.
          </p>
        </div>
        <label className="flex items-center gap-2 text-[11px]">
          <span className="font-semibold uppercase tracking-wide text-zinc-500">Leaderboard counts calls from</span>
          <select
            id="dialer-call-source"
            value={source.data?.mode ?? "device"}
            onChange={(e) => void setSource(e.target.value as CallSource)}
            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-800 dark:bg-zinc-950"
          >
            <option value="device">Founder OS dialer</option>
            <option value="manual">Manual log</option>
          </select>
        </label>
      </div>

      <AppDownload release={app.data ?? null} loading={app.loading} />

      {error && <p className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">{error}</p>}

      <PairRequests
        requests={requests.data?.requests ?? []}
        agents={agents}
        onApprove={async (id, telecallerId) => { await dialerApi.approve(id, telecallerId); requests.refresh(); board.refresh(); }}
        onReject={(id) => run(() => dialerApi.reject(id))}
      />

      {config && inPaymentWindow(config) && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
          Payment follow-up window is open ({config.paymentFollowUpStart}–{config.paymentFollowUpEnd} IST): every paired phone is halted from lead calling and is dialling its region&apos;s overdue Business-outstanding clients.
        </p>
      )}

      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Live board · today</h4>
        <LiveBoard
          rows={board.data?.agents ?? []}
          onReset={(id, name) => setConfirm({ kind: "reset", id, name })}
          onUnpair={(id, name) => setConfirm({ kind: "unpair", id, name })}
        />
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Hourly report</h4>
          <input id="dialer-report-day" type="date" value={day} max={istToday()} onChange={(e) => setDay(e.target.value || istToday())}
            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-800 dark:bg-zinc-950" />
        </div>
        {report.data && config ? <HourlyReport agents={report.data.agents} config={config} /> : <p className="text-[11px] text-zinc-500">Loading…</p>}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Recordings · same day</h4>
        {recordings.data ? <Recordings calls={recordings.data.calls} config={config} /> : <p className="text-[11px] text-zinc-500">Loading…</p>}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Pushed batches · last 30 days</h4>
        {batches.data ? (
          <DialerBatches batches={batches.data.batches}
            onRemove={(b) => setConfirm({ kind: "batch", id: b.batchId, name: `${b.waiting} waiting lead(s) from ${[b.region, b.state].filter(Boolean).join(" · ") || "this batch"}` })} />
        ) : <p className="text-[11px] text-zinc-500">Loading…</p>}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Not reachable · gave up after {config?.retryMax ?? "N"} tries · last 7 days</h4>
        {unreachable.data ? <Unreachable items={unreachable.data.items} config={config} /> : <p className="text-[11px] text-zinc-500">Loading…</p>}
      </div>

      <details className="space-y-2">
        <summary className="cursor-pointer text-xs font-bold uppercase tracking-wide text-zinc-500">Dialer settings</summary>
        {config && <DialerSettings config={config} agents={agents} onSave={async (cfg) => { await dialerApi.saveConfig(cfg); board.refresh(); report.refresh(); }} />}
      </details>

      <ConfirmDialog
        open={!!confirm}
        busy={busy}
        title={confirm?.kind === "reset" ? `Reset ${confirm?.name}?` : confirm?.kind === "batch" ? `Remove ${confirm?.name}?` : `Unpair ${confirm?.name}'s phone?`}
        message={confirm?.kind === "batch" ? "Every waiting lead of this batch (new, retries and callbacks) leaves the agents' dialers. Phones drop them on their next sync, within a minute while the dialer is open. Calls already made stay in the report. Pushing the leads again queues them again." : confirm?.kind === "reset" ? (
          <div className="space-y-2">
            <p>Leads waiting in the queue are pulled back, any open break is ended, and the status goes back to idle.</p>
            <label className="flex items-start gap-2">
              <input id="dialer-reset-wipe" type="checkbox" checked={wipeToday} onChange={(e) => setWipeToday(e.target.checked)} className="mt-0.5" />
              <span>
                Also delete <b>today&apos;s</b> calls, breaks and recordings for this agent (e.g. test data).
                <span className="block text-rose-600 dark:text-rose-400">This cannot be undone.</span>
              </span>
            </label>
          </div>
        ) : "The phone stops syncing and must be paired again. Anything it has not synced yet stays on the phone until it is re-paired. An open break is ended."}
        confirmLabel={confirm?.kind === "reset" && wipeToday ? "Reset and delete today" : CONFIRM_TITLE[confirm?.kind ?? "reset"]}
        onCancel={() => { setConfirm(null); setWipeToday(false); }}
        onConfirm={() => void doConfirm()}
      />
    </section>
  );
}
