"use client";

// components/ops-console/RulesTab.tsx — the authored rules and their effects.
//
// A rule is the executable form of a coverage decision (§7). This tab shows what
// exists, with the SAME store the dispatcher reads, and the effects inspector —
// "the last rows this rule swallowed" — so a decision is never a blind guess.
import React, { useState } from "react";
import { Search, ShieldOff } from "lucide-react";
import { Button, Drawer, EmptyState, ErrorState, Pager, Skeleton } from "@/components/ui";
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchRuleEffects, retireRule } from "@/ops/api";
import { useRules } from "@/ops/useOps";
import type { RuleRow } from "@/ops/types";
import { DecisionBadge, when } from "./shared";

function EffectsDrawer({ rule, onClose }: { rule: RuleRow; onClose: () => void }) {
  const query = useLiveQuery(() => fetchRuleEffects(rule.id), { events: ["data-changed"], deps: [rule.id] });
  const rows = query.data?.rows ?? [];
  return (
    <Drawer title={rule.name || rule.eventType} subtitle={`effects · last ${rows.length} rows this rule resolved`} onClose={onClose} width="max-w-lg">
      <div className="space-y-2 px-5 py-4">
        {query.loading ? <Skeleton className="h-24 w-full" /> : rows.length === 0 ? (
          <p className="text-[11px] text-[var(--text-tertiary)]">No rows resolved by this rule yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--border-card)]">
            {rows.map((r) => (
              <li key={r.eventId} className="flex items-center gap-2 py-1.5 text-[11px]">
                <span className="font-mono text-[10px] text-[var(--text-secondary)]">{r.eventType || r.eventId}</span>
                <span className="text-[var(--text-tertiary)]">{r.entityId}</span>
                <span className="flex-1" />
                <DecisionBadge decision={r.resolution} />
                <span className="text-[var(--text-tertiary)]">{when(r.resolvedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Drawer>
  );
}

export function RulesTab() {
  const [q, setQ] = useState("");
  const [effects, setEffects] = useState<RuleRow | null>(null);
  const [confirmId, setConfirmId] = useState("");
  const [error, setError] = useState("");
  const query = useRules();

  async function retire(id: string) {
    setError("");
    try {
      await retireRule(id);
      setConfirmId("");
      query.refresh();
    } catch (e: any) {
      setError(String(e?.message ?? "could not retire the rule"));
    }
  }

  if (query.loading && !query.data) return <Skeleton className="h-40 w-full" />;
  if (query.error) return <ErrorState message="Could not load rules." onRetry={query.refresh} />;
  const rows = query.data?.rows ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-label font-semibold text-[var(--text-primary)]">Rules</span>
        <span className="text-[11px] text-[var(--text-tertiary)]">{query.data?.total ?? 0} authored</span>
        <span className="flex-1" />
        <div className="flex items-center gap-1 rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2">
          <Search size={12} className="text-[var(--text-tertiary)]" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              query.search(e.target.value);
            }}
            placeholder="Search event type or name…"
            className="w-44 bg-transparent py-1.5 text-[11px] text-[var(--text-primary)] outline-none"
          />
        </div>
      </div>

      {error ? <p className="text-[11px] font-semibold text-[var(--color-danger)]">{error}</p> : null}

      {rows.length === 0 ? (
        <EmptyState icon={<ShieldOff size={22} />} title="No rules authored yet"
          description="Classify a group on the Unclassified tab — the decision becomes a rule here and covers every future matching row." />
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="rounded-[var(--radius-card)] border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[12px] font-semibold text-[var(--text-primary)]">{r.eventType}</span>
                {r.enabled ? null : <span className="rounded bg-[var(--surface-sunken)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--color-warning)]">retired</span>}
                <span className="text-[11px] text-[var(--text-secondary)]">{r.name}</span>
                <span className="flex-1" />
                {r.actions.map((a, i) => <DecisionBadge key={i} decision={a.kind === "notify" ? `notify ${a.params?.employeeIds?.length ?? 0}` : a.kind} />)}
                <span className="text-[10px] tabular-nums text-[var(--text-tertiary)]">p{r.priority} · v{r.version}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-tertiary)]">
                <span className="font-mono">{r.conditionHash ? `#${r.conditionHash.slice(0, 8)}` : "whole type"}</span>
                <span>updated {when(r.updatedAt)}</span>
                <span className="flex-1" />
                <Button size="sm" variant="ghost" onClick={() => setEffects(r)}>Effects</Button>
                {r.enabled ? (
                  confirmId === r.id ? (
                    <>
                      <Button size="sm" variant="danger" onClick={() => retire(r.id)}>Confirm retire</Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirmId("")}>Cancel</Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setConfirmId(r.id)}>Retire</Button>
                  )
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {query.data ? (
        <Pager page={query.data.page} limit={query.data.limit} total={query.data.total} totalPages={query.data.totalPages} onPage={query.setPage} noun="rules" />
      ) : null}

      {effects ? <EffectsDrawer rule={effects} onClose={() => setEffects(null)} /> : null}
    </div>
  );
}