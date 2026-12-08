"use client";

// CampaignForm.tsx — create / edit one campaign in the shared Drawer. The
// server validates everything again (modules/campaigns/pure.ts#normalizeCampaign)
// and refuses a window that overlaps another campaign for the same agents.
import React, { useState } from "react";
import { Button, Drawer } from "@/components/ui";
import { createCampaign, KIND_LABEL, updateCampaign, type CampaignDraft, type CampaignKind, type CampaignView } from "@/campaigns/api";
import { useCampaignOptions } from "@/campaigns/useCampaigns";
import { callerLabel, istToday, todaysWindowClosed, WEEKDAYS } from "@/campaigns/schedule";

const REGIONS = ["R1", "R2", "R3", "R4"];
const input = "h-9 w-full rounded-[var(--radius-control)] border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 text-sm text-[var(--text-primary)]";
const KIND_HELP: Record<CampaignKind, string> = {
  lead_gen: "Calls the region's client book, a daily quota per agent, continuing along the list each run until every client is covered — then a new cycle starts.",
  payment: "Calls the region's overdue debtors (Disputed clients excluded), promised dates first.",
  estimate: "Calls clients with an open (sent or draft) estimate in the region, the stalest follow-up note first. The phone comes from the estimate, else from its Customer Master account.",
};

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-semibold text-[var(--text-secondary)]">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-[var(--text-tertiary)]">{hint}</span>}
    </label>
  );
}

function Chips<T extends string | number>({ options, value, onChange }: { options: Array<{ value: T; label: string }>; value: T[]; onChange: (v: T[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button key={String(o.value)} type="button" onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
            className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? "border-[var(--color-brand-indigo)] bg-[color-mix(in_srgb,var(--color-brand-indigo)_12%,transparent)] text-[var(--color-brand-indigo)]" : "border-[var(--border-card)] text-[var(--text-secondary)]"}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function blank(region: string): CampaignDraft {
  return {
    name: "", kind: "lead_gen", status: "active", region, agents: [], clientTypes: [], strategy: "route",
    dailyQuota: 50, maxDisconnects: 3, windowStart: "10:30", windowEnd: "13:00", repeatKind: "daily",
    repeatEvery: 2, weekdays: [1, 2, 3, 4, 5, 6], startDate: istToday(), endDate: null,
  };
}

export default function CampaignForm({ editing, regions, onClose, onSaved }: {
  editing: CampaignView | null;
  /** Regions this viewer may manage (all four for the sales head). */
  regions: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const allowed = regions.length ? regions : REGIONS;
  const [d, setD] = useState<CampaignDraft>(() => (editing ? { ...editing } : blank(allowed[0] ?? "R1")));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data: options } = useCampaignOptions();
  const set = <K extends keyof CampaignDraft>(key: K, value: CampaignDraft[K]) => setD((prev) => ({ ...prev, [key]: value }));
  const agents = options?.agents[d.region] ?? [];

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      if (editing) await updateCampaign(editing.id, d);
      else await createCampaign(d);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer title={editing ? `Edit ${editing.name}` : "New campaign"} subtitle="Times are IST. During the window the phones dial only this campaign." onClose={onClose} width="max-w-xl">
      <div className="space-y-4 p-5">
        <Field label="Campaign type">
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(KIND_LABEL) as CampaignKind[]).map((k) => (
              <button key={k} type="button" disabled={!!editing} onClick={() => set("kind", k)}
                className={`rounded-[var(--radius-control)] border px-2 py-2 text-xs font-semibold disabled:opacity-60 ${d.kind === k ? "border-[var(--color-brand-indigo)] text-[var(--color-brand-indigo)]" : "border-[var(--border-card)] text-[var(--text-secondary)]"}`}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <span className="block text-[11px] text-[var(--text-tertiary)]">{KIND_HELP[d.kind]}</span>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name"><input className={input} value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="R1 flour mills — morning" /></Field>
          <Field label="Region">
            <select className={input} value={d.region} onChange={(e) => setD((p) => ({ ...p, region: e.target.value, agents: [] }))}>
              {allowed.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Callers" hint="None picked = every telecaller seated in the region. Team leads and the sales head dial only when picked.">
          {agents.length ? <Chips options={agents.map((a) => ({ value: a.id, label: callerLabel(a) }))} value={d.agents} onChange={(v) => set("agents", v)} />
            : <span className="text-xs text-[var(--text-tertiary)]">No telecaller is seated in {d.region}.</span>}
        </Field>

        {d.kind === "lead_gen" && (
          <>
            <Field label="Calling order">
              <select className={input} value={d.strategy} onChange={(e) => set("strategy", e.target.value as CampaignDraft["strategy"])}>
                <option value="route">Field staff route (district sequence), then business value</option>
                <option value="value">Highest business value first</option>
              </select>
            </Field>
            <Field label="Client types" hint="None picked = every type.">
              <Chips options={(options?.clientTypes ?? []).map((t) => ({ value: t, label: t }))} value={d.clientTypes} onChange={(v) => set("clientTypes", v)} />
            </Field>
            <Field label="New clients per agent per run">
              <input type="number" min={1} max={500} className={input} value={d.dailyQuota} onChange={(e) => set("dailyQuota", Number(e.target.value))} />
            </Field>
          </>
        )}

        <div className="grid grid-cols-3 gap-3">
          <Field label="Window starts"><input type="time" className={input} value={d.windowStart} onChange={(e) => set("windowStart", e.target.value)} /></Field>
          <Field label="Window ends"><input type="time" className={input} value={d.windowEnd} onChange={(e) => set("windowEnd", e.target.value)} /></Field>
          <Field label="Disconnect limit" hint="Not-connected tries before a client leaves.">
            <input type="number" min={1} max={10} className={input} value={d.maxDisconnects} onChange={(e) => set("maxDisconnects", Number(e.target.value))} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Repeats">
            <select className={input} value={d.repeatKind} onChange={(e) => set("repeatKind", e.target.value as CampaignDraft["repeatKind"])}>
              <option value="daily">Every day</option>
              <option value="every_n">Every N days (2 = alternate days)</option>
              <option value="weekdays">On chosen weekdays</option>
            </select>
          </Field>
          {d.repeatKind === "every_n" && (
            <Field label="Every how many days"><input type="number" min={2} max={30} className={input} value={d.repeatEvery} onChange={(e) => set("repeatEvery", Number(e.target.value))} /></Field>
          )}
        </div>
        {d.repeatKind === "weekdays" && <Chips options={WEEKDAYS} value={d.weekdays} onChange={(v) => set("weekdays", v)} />}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start date"><input type="date" className={input} value={d.startDate} onChange={(e) => set("startDate", e.target.value)} /></Field>
          <Field label="End date (optional)"><input type="date" className={input} value={d.endDate ?? ""} onChange={(e) => set("endDate", e.target.value || null)} /></Field>
        </div>

        {d.status === "active" && todaysWindowClosed(d) && (
          <p className="rounded-[var(--radius-control)] bg-[var(--surface-soft)] px-3 py-2 text-xs text-[var(--color-warning,#b45309)]">
            Today&apos;s {d.windowStart}–{d.windowEnd} window has already closed — this campaign first dials on its next run day.
          </p>
        )}
        {error && <p className="rounded-[var(--radius-control)] bg-[color-mix(in_srgb,var(--color-danger)_10%,transparent)] px-3 py-2 text-xs text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={save}>{busy ? "Saving…" : editing ? "Save changes" : "Create campaign"}</Button>
        </div>
      </div>
    </Drawer>
  );
}
