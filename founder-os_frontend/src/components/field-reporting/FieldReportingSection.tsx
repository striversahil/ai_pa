"use client";

// FieldReportingSection — Sales Controller home for field-report intake:
// connected forms, region owners, and the same draft inbox the Field Visit tab
// shows. A source is an account + form already delivering; there is no new
// public endpoint per form.
import { useCallback, useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { fetchOptions, fetchSources, pauseSource, updateSource } from "@/field-reporting/api";
import { REGION_CODES, type FieldReportOptions, type FieldReportSource } from "@/field-reporting/types";
import DraftInbox from "./DraftInbox";
import SourceWizard from "./SourceWizard";

const primaryBtn = "rounded-lg bg-brand-indigo px-3 py-1.5 text-[11px] font-bold text-white transition disabled:opacity-40";
const smallBtn = "rounded-lg border border-[var(--border-card)] px-2 py-0.5 text-[9px] font-bold text-[var(--text-secondary)] transition hover:bg-[var(--bg-input)] disabled:opacity-40";

function ownerNames(source: FieldReportSource, options: FieldReportOptions | null): string {
  const map = new Map((options?.staff ?? []).map((row) => [row.id, row.name]));
  return REGION_CODES.map((code) => source.regionOwners[code] ? `${code} ${map.get(source.regionOwners[code]) ?? "staff"}` : "").filter(Boolean).join(" · ");
}

export default function FieldReportingSection() {
  const [wizard, setWizard] = useState<{ source: FieldReportSource | null } | null>(null);
  const [pauseTarget, setPauseTarget] = useState<FieldReportSource | null>(null);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);

  const sources = useLiveDashboard(
    useCallback(() => fetchSources(), []),
    { events: ["integrations", "field-staff"], pollMs: 60_000 },
  );
  const options = useLiveDashboard(
    useCallback(() => fetchOptions(), []),
    { events: ["integrations", "master-data"], pollMs: 120_000 },
  );
  const rows = sources.data?.sources ?? [];

  const resume = async (source: FieldReportSource) => {
    setBusyId(source.id); setError(null);
    try {
      await updateSource(source.id, {
        label: source.label, provider: source.provider, instanceKey: source.instanceKey,
        formId: source.formId, formName: source.formName, clientType: source.clientType,
        active: true, mapping: source.mapping, regionOwners: source.regionOwners,
      });
      sources.refresh();
    } catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusyId(""); }
  };

  const pause = async () => {
    if (!pauseTarget) return;
    setBusyId(pauseTarget.id); setError(null);
    try { await pauseSource(pauseTarget.id); setPauseTarget(null); sources.refresh(); }
    catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusyId(""); }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">Field reporting</h3>
          <p className="text-[10px] text-[var(--text-tertiary)]">
            Native Field Logger reports and connected custom webhooks land here as reviewable drafts. Nothing writes to the Customer Master until a person confirms it.
          </p>
        </div>
        <span className="flex-1" />
        {pending > 0 ? <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-400">{pending} waiting</span> : null}
        <button type="button" className={primaryBtn}
          onClick={() => setWizard({ source: null })} disabled={!options.data}>
          Connect a form
        </button>
      </div>

      {error ? <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400">{error}</p> : null}
      {options.error ? <p className="text-[10px] text-amber-600 dark:text-amber-400">Form options failed to load. The inbox still works, but a new source cannot be mapped until they load.</p> : null}

      <div className="grid gap-2 md:grid-cols-2">
        {rows.map((source) => {
          const counts = source.counts ?? {};
          return (
            <div key={source.id} className="rounded-xl border border-[var(--border-card)] p-2.5">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-bold text-[var(--text-primary)]">{source.label}</p>
                  <p className="truncate text-[9px] text-[var(--text-tertiary)]">
                    {source.formName || source.formId} · {source.provider}/{source.instanceKey}
                  </p>
                </div>
                <span className={`rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase ring-1 ${source.active ? "bg-emerald-500/10 text-emerald-600 ring-emerald-500/30 dark:text-emerald-400" : "bg-zinc-500/10 text-zinc-500 ring-zinc-500/20"}`}>
                  {source.active ? "live" : "paused"}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1 text-[9px] text-[var(--text-tertiary)]">
                <span>{source.clientType || "no client type"}</span>
                <span>· {(counts.draft ?? 0) + (counts.needs_review ?? 0)} waiting</span>
                <span>· {counts.confirmed ?? 0} confirmed</span>
                {source.lastDeliveryAt ? <span>· last {source.lastDeliveryAt.slice(0, 10)}</span> : null}
              </div>
              {ownerNames(source, options.data) ? <p className="mt-0.5 truncate text-[9px] text-[var(--text-tertiary)]">Owners: {ownerNames(source, options.data)}</p> : null}
              <div className="mt-1.5 flex items-center gap-1.5">
                <button type="button" className={smallBtn} onClick={() => setWizard({ source })}>Edit mapping</button>
                {source.active ? (
                  <button type="button" className={smallBtn} disabled={busyId === source.id} onClick={() => setPauseTarget(source)}>Pause</button>
                ) : (
                  <button type="button" className={smallBtn} disabled={busyId === source.id} onClick={() => void resume(source)}>
                    {busyId === source.id ? "Resuming…" : "Resume"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {!sources.loading && rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-card)] p-3 text-[10px] text-[var(--text-tertiary)] md:col-span-2">
            No form is connected yet. Send one test submission to an integration account, then use <strong>Connect a form</strong> to choose it and map its columns.
          </div>
        ) : null}
      </div>

      <DraftInbox title="Incoming field reports" onCount={setPending} />

      {wizard ? (
        <SourceWizard
          source={wizard.source}
          options={options.data}
          onClose={() => setWizard(null)}
          onSaved={() => { sources.refresh(); options.refresh(); }}
        />
      ) : null}

      <ConfirmDialog
        open={!!pauseTarget}
        title={`Pause ${pauseTarget?.label ?? "this source"}?`}
        message="New submissions will be ignored and marked as skipped. Existing drafts stay reviewable. You can resume the source later."
        confirmLabel="Pause source"
        busy={!!busyId}
        onConfirm={() => void pause()}
        onCancel={() => { if (!busyId) setPauseTarget(null); }}
      />
    </section>
  );
}
