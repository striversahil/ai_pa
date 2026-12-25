"use client";

// PeriodRangePicker — the shared Sales-style period switcher + custom from→to
// window (presets, 93-day server clamp, no future dates). Used by the Sales
// leaderboard header and the Digital Marketing lead dashboard.
import { useState } from "react";
import { CalendarDays } from "lucide-react";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-color)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-card)]";

export interface PeriodOption {
  key: string;
  label: string;
}

export interface PeriodRangePickerProps {
  period: string;
  periods: PeriodOption[];
  onPeriod: (key: string) => void;
  /** Server's IST today (YYYY-MM-DD) — the custom picker never reaches the future. */
  today?: string;
  /** Applied custom from → to window (null = a preset is active). */
  custom?: { from: string; to: string } | null;
  /** Seed the custom inputs when the picker opens. */
  seed?: { from: string; to: string } | null;
  /** The server capped the requested span. */
  customClamped?: boolean;
  onCustom?: (from: string, to: string) => void;
  onClearCustom?: () => void;
}

export default function PeriodRangePicker({
  period,
  periods,
  onPeriod,
  today = "",
  custom = null,
  seed = null,
  customClamped = false,
  onCustom,
  onClearCustom,
}: PeriodRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const apply = () => {
    if (!draft?.from || !draft?.to) return;
    const [f, t] = draft.from > draft.to ? [draft.to, draft.from] : [draft.from, draft.to];
    onCustom?.(f, today && t > today ? today : t);
    setOpen(false);
  };
  return (
    <>
      <div
        role="group"
        aria-label="Chase window"
        className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-card)] bg-[var(--surface-sunken)] p-1"
      >
        {periods.map((p) => {
          const active = !custom && period === p.key;
          return (
            <button
              key={p.key}
              type="button"
              onClick={() => onPeriod(p.key)}
              aria-pressed={active}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all active:scale-[0.98] ${FOCUS} ${
                active
                  ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/25"
                  : "text-[var(--text-tertiary)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)]"
              }`}
            >
              {p.label}
            </button>
          );
        })}
        {onCustom && (
          <button
            type="button"
            onClick={() => { setOpen((o) => !o); setDraft(seed); }}
            aria-expanded={open}
            aria-pressed={!!custom}
            title="Pick a custom from -> to window"
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all active:scale-[0.98] ${FOCUS} ${
              custom
                ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/25"
                : "text-[var(--text-tertiary)] hover:bg-[var(--bg-card)] hover:text-[var(--text-primary)]"
            }`}
          >
            <CalendarDays className="h-3 w-3" aria-hidden="true" />
            Custom
          </button>
        )}
      </div>

      {onCustom && open && (
        <div
          role="group"
          aria-label="Custom range"
          className="flex flex-wrap items-center justify-end gap-1.5 rounded-xl border border-[var(--border-card)] bg-[var(--surface-sunken)] p-1"
        >
          <input
            type="date"
            value={draft?.from ?? ""}
            max={draft?.to || today || undefined}
            onChange={(e) => setDraft((d) => ({ from: e.target.value, to: d?.to ?? e.target.value }))}
            aria-label="From date"
            className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)]"
          />
          <span className="text-[11px] text-[var(--text-tertiary)]" aria-hidden="true">→</span>
          <input
            type="date"
            value={draft?.to ?? ""}
            min={draft?.from || undefined}
            max={today || undefined}
            onChange={(e) => setDraft((d) => ({ from: d?.from ?? e.target.value, to: e.target.value }))}
            aria-label="To date"
            className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)]"
          />
          <button
            type="button"
            onClick={apply}
            disabled={!draft?.from || !draft?.to}
            className={`rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-indigo-700 disabled:opacity-40 ${FOCUS}`}
          >
            Apply
          </button>
          <button
            type="button"
            onClick={() => { setOpen(false); onClearCustom?.(); }}
            aria-label="Clear custom range"
            title="Back to the preset window"
            className={`grid h-6 w-6 place-items-center rounded-full border border-[var(--border-card)] text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)] ${FOCUS}`}
          >
            ×
          </button>
        </div>
      )}
      {custom && customClamped && (
        <p className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
          Range capped to 93 days — pick a shorter window for a fuller view.
        </p>
      )}
    </>
  );
}
