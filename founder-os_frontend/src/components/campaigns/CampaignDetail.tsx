"use client";

// CampaignDetail.tsx — one campaign's KPIs by agent, by day and by disposition,
// plus its run log, in the shared Drawer.
import React, { useState } from "react";
import { Button, Drawer, Skeleton, Table, tdClass, thClass } from "@/components/ui";
import { rerunCampaign } from "@/campaigns/api";
import { useCampaignDetail } from "@/campaigns/useCampaigns";
import { fmtTalk, pct, repeatLabel } from "@/campaigns/schedule";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{title}</h3>
      {children}
    </section>
  );
}

export default function CampaignDetail({ id, canManage, onClose }: { id: string; canManage: boolean; onClose: () => void }) {
  const { data, loading, error } = useCampaignDetail(id);
  const [note, setNote] = useState("");
  const c = data?.campaign;

  const rerun = async () => {
    try {
      await rerunCampaign(id);
      setNote("Today's run will be rebuilt on the next phone pull inside the window.");
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  return (
    <Drawer
      title={c?.name ?? "Campaign"}
      subtitle={c ? `${c.kindLabel} · ${c.region} · ${c.windowStart}–${c.windowEnd} IST · ${repeatLabel(c)}` : undefined}
      onClose={onClose}
      width="max-w-3xl"
      headerRight={canManage && c?.status === "active" ? <Button size="sm" variant="secondary" onClick={rerun}>Rebuild today&apos;s run</Button> : undefined}
    >
      <div className="space-y-6 p-5">
        {note && <p className="text-xs text-[var(--text-secondary)]">{note}</p>}
        {loading && <Skeleton className="h-40" />}
        {error && !data ? <p className="text-sm text-[var(--color-danger)]">{String((error as Error)?.message ?? error)}</p> : null}
        {data && c && (
          <>
            <Section title="By agent">
              <Table>
                <thead><tr>{["Agent", "Queued", "Waiting", "Calls", "Connected", "Disconnects", "Talk"].map((h) => <th key={h} className={thClass}>{h}</th>)}</tr></thead>
                <tbody>
                  {data.byAgent.map((a) => (
                    <tr key={a.telecallerId}>
                      <td className={tdClass}>{a.name}</td>
                      <td className={tdClass}>{a.queued}</td>
                      <td className={tdClass}>{a.pending}</td>
                      <td className={tdClass}>{a.calls}</td>
                      <td className={tdClass}>{a.connected} ({pct(a.connected, a.calls)})</td>
                      <td className={tdClass}>{a.disconnects}</td>
                      <td className={tdClass}>{fmtTalk(a.talkSec)}</td>
                    </tr>
                  ))}
                  {data.byAgent.length === 0 && <tr><td className={tdClass} colSpan={7}>No calls yet.</td></tr>}
                </tbody>
              </Table>
            </Section>
            <Section title="By day">
              <Table>
                <thead><tr>{["Day", "Queued", "Calls", "Connected", "Disconnects"].map((h) => <th key={h} className={thClass}>{h}</th>)}</tr></thead>
                <tbody>
                  {data.byDay.map((d) => (
                    <tr key={d.day}>
                      <td className={tdClass}>{d.day}</td>
                      <td className={tdClass}>{d.queued}</td>
                      <td className={tdClass}>{d.calls}</td>
                      <td className={tdClass}>{d.connected} ({pct(d.connected, d.calls)})</td>
                      <td className={tdClass}>{d.disconnects}</td>
                    </tr>
                  ))}
                  {data.byDay.length === 0 && <tr><td className={tdClass} colSpan={5}>No runs yet.</td></tr>}
                </tbody>
              </Table>
            </Section>
            <Section title="Dispositions">
              <div className="flex flex-wrap gap-2">
                {data.byDisposition.map((d) => (
                  <span key={d.disposition} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${d.connected ? "bg-[color-mix(in_srgb,var(--color-success)_14%,transparent)] text-[var(--color-success)]" : "bg-[var(--bg-input)] text-[var(--text-secondary)]"}`}>
                    {d.label} · {d.calls}
                  </span>
                ))}
                {data.byDisposition.length === 0 && <span className="text-xs text-[var(--text-tertiary)]">No dispositions yet.</span>}
              </div>
            </Section>
            <Section title="Run log">
              <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                {data.runs.map((r) => (
                  <li key={r.day}>{r.day} · cycle {r.cycle} · {r.queued} clients queued{r.note ? ` · ${r.note}` : ""}</li>
                ))}
                {data.runs.length === 0 && <li>Nothing has run yet — the first phone pull inside a window builds the day&apos;s list.</li>}
              </ul>
            </Section>
          </>
        )}
      </div>
    </Drawer>
  );
}
