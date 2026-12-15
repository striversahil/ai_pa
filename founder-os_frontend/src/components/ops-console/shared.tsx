"use client";

// components/ops-console/shared.tsx — the small presentational atoms the console
// tabs share. Kept together so a decision chip or a presence strip can never be
// re-implemented per tab (one look, one meaning).
import React from "react";
import { relAgo as relTime } from "@/lib/format";
import type { UnclassifiedGroup } from "@/ops/types";

export function DecisionBadge({ decision }: { decision: string }) {
  const tone =
    decision === "notify"
      ? "bg-[color-mix(in_srgb,var(--color-brand-indigo)_12%,transparent)] text-[var(--color-brand-indigo)]"
      : "bg-[var(--surface-sunken)] text-[var(--text-secondary)]";
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${tone}`}>{decision || "none"}</span>;
}

export function CountBadge({ count }: { count: number }) {
  return (
    <span className="inline-flex min-w-[22px] items-center justify-center rounded-full bg-[var(--color-danger)] px-1.5 text-[10px] font-bold leading-[18px] text-white">
      {count > 999 ? "999+" : count}
    </span>
  );
}

export function when(iso: string): string {
  if (!iso) return "—";
  return relTime(iso) || iso;
}

/** The field-presence strip: a condition must key on a STABLE field (§12.1). */
export function FieldStrip({ fields }: { fields: UnclassifiedGroup["fields"] }) {
  if (!fields.length) return <p className="text-[11px] text-[var(--text-tertiary)]">No changed fields recorded on the sample.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {fields.map((f) => {
        const stable = f.present >= f.total;
        return (
          <span
            key={f.path}
            title={stable ? "present in every sampled row" : `present in ${f.present} of ${f.total} sampled rows`}
            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
              stable
                ? "border-[color-mix(in_srgb,var(--color-success)_35%,transparent)] text-[var(--color-success)]"
                : "border-[color-mix(in_srgb,var(--color-warning)_40%,transparent)] text-[var(--color-warning)]"
            }`}
          >
            {f.path}
            <span className="opacity-70">{f.present}/{f.total}</span>
          </span>
        );
      })}
    </div>
  );
}

/** Changed-field expansion for `*.updated` — read from `core_log.changes` (§12.1). */
export function ChangedChips({ changed }: { changed: UnclassifiedGroup["changed"] }) {
  if (!changed.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">changed</span>
      {changed.slice(0, 12).map((c) => (
        <span key={c.field} className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] tabular-nums">
          {c.field} <span className="opacity-60">{c.count}</span>
        </span>
      ))}
    </div>
  );
}

export function PreviewBlock({ preview }: { preview: UnclassifiedGroup["preview"] }) {
  const text = JSON.stringify(preview ?? {}, null, 0);
  return (
    <pre className="max-h-28 overflow-auto rounded-md bg-[var(--surface-sunken)] p-2 text-[10px] leading-relaxed text-[var(--text-secondary)]">
      {text.length > 1200 ? `${text.slice(0, 1200)}…` : text}
    </pre>
  );
}