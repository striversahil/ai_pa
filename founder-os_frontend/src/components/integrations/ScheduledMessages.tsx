"use client";

import { useState } from "react";
import { Badge, Button, Pager } from "@/components/ui";
import { usePagedQuery } from "@/hooks/usePagedQuery";
import { pauseJob, retryJob, setConsent, type Job } from "@/integrations/messaging";
import { relAgo } from "@/lib/format";
import { inputClass } from "./gateway-ui";

const states: Record<string, string> = {
  scheduled: "Scheduled", paused: "Paused", held: "Held", complete: "Complete",
  stopped: "Stopped", sending: "Sending", uncertain: "Needs review",
};

export function ScheduledMessages() {
  const query = usePagedQuery<Job>("/integrations/ap-flow/messaging/jobs", { events: ["integrations"] });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const act = async (id: string, fn: () => Promise<{ message: string }>) => {
    setBusy(id); setError("");
    try { await fn(); query.refresh(); }
    catch (e: any) { setError(e.message || "Could not update schedule"); }
    finally { setBusy(""); }
  };
  return <div className="space-y-3">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-base font-extrabold text-[var(--text-primary)]">Scheduled messages</h2>
        <p className="text-[11px] text-[var(--text-secondary)]">Every quote follow-up and dispatch notification, with its next send and delivery state.</p>
      </div>
      <input className={`${inputClass} max-w-xs`} placeholder="Search client, quote, state or phone" value={query.q} onChange={(e) => query.setQ(e.target.value)} />
    </div>
    {error && <p role="alert" className="rounded-lg bg-[var(--color-danger)]/10 px-3 py-2 text-[11px] text-[var(--color-danger)]">{error}</p>}
    {query.loading && !query.hasData ? <p className="text-xs text-[var(--text-tertiary)]">Loading schedules…</p> : !query.rows.length ? (
      <p className="rounded-xl border border-[var(--border-card)] p-4 text-xs text-[var(--text-secondary)]">No scheduled messages yet.</p>
    ) : <div className="overflow-x-auto rounded-xl border border-[var(--border-card)]">
      <table className="w-full min-w-[780px] text-left text-[11px]">
        <thead className="bg-[var(--bg-input)] text-[9px] uppercase tracking-wide text-[var(--text-tertiary)]">
          <tr><th className="px-3 py-2">Client / quote</th><th className="px-3 py-2">Automation</th><th className="px-3 py-2">Recipient</th><th className="px-3 py-2">Next send</th><th className="px-3 py-2">State</th><th className="px-3 py-2 text-right">Actions</th></tr>
        </thead>
        <tbody>{query.rows.map((job) => <tr key={job.id} className="border-t border-[var(--border-card)] align-top">
          <td className="px-3 py-2"><strong>{job.label || job.ref}</strong><div className="font-mono text-[10px] text-[var(--text-tertiary)]">{job.ref}</div></td>
          <td className="px-3 py-2">{job.kind}<div className="text-[10px] text-[var(--text-tertiary)]">{job.sent} sent</div></td>
          <td className="px-3 py-2 font-mono text-[10px]">{job.phone || "—"}</td>
          <td className="px-3 py-2">{job.due ? relAgo(job.due) : "—"}</td>
          <td className="px-3 py-2"><Badge tone={job.state === "scheduled" ? "success" : job.state === "held" || job.state === "uncertain" ? "warning" : "neutral"}>{states[job.state] || job.state}</Badge>
            {job.reason ? <div className="mt-1 max-w-[220px] text-[10px] text-[var(--text-tertiary)]">{job.reason}</div> : null}</td>
          <td className="px-3 py-2 text-right">
            {job.state === "scheduled" && <Button size="sm" variant="ghost" disabled={busy === job.id} onClick={() => void act(job.id, () => pauseJob(job.id))}>Pause</Button>}
            {["held", "paused"].includes(job.state) && <Button size="sm" variant="secondary" disabled={busy === job.id} onClick={() => void act(job.id, () => retryJob(job.id))}>Retry</Button>}
            {job.state === "held" && job.reason === "Consent required" && <div className="mt-1 flex gap-1">
              <input className={inputClass} placeholder="Consent date and source" value={evidence[job.id] || ""} onChange={(e) => setEvidence({ ...evidence, [job.id]: e.target.value })} />
              <Button size="sm" disabled={busy === job.id || !(evidence[job.id] || "").trim()} onClick={() => void act(job.id, () => setConsent(job.id, evidence[job.id] || ""))}>Record</Button>
            </div>}
          </td>
        </tr>)}</tbody>
      </table>
    </div>}
    {!!query.total && <Pager page={query.page} limit={query.limit} total={query.total} totalPages={query.totalPages} onPage={query.setPage} noun="messages" />}
  </div>;
}
