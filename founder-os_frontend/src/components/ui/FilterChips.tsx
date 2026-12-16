"use client";

/**
 * FilterChips — one row of count-bearing pill filters.
 *
 * The ONE home for this shape: the Quotes board and the Analyzer render their
 * region AND business-unit axes through it, and both dispatch surfaces render
 * their region/BU chips the same way. A chip's `key` is the filter value the
 * server (or the list model) expects; `''` is always the "all" chip.
 */
export type FilterChip = {
  /** Filter value — `''` renders the "all" chip. */
  key: string;
  label: string;
  count: number;
};

export function FilterChips({ chips, active, onPick, titleOf, mark, className, ariaLabel }: {
  chips: FilterChip[];
  /** The currently selected key ('' when unfiltered). */
  active: string;
  onPick: (key: string) => void;
  /** Optional tooltip per chip — e.g. a region's full name. */
  titleOf?: (key: string) => string | undefined;
  /** Optional inline badge on ONE chip — e.g. "yours" on the agent's region. */
  mark?: { key: string; label: string };
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className={`flex flex-wrap items-center gap-1.5${className ? ` ${className}` : ""}`}>
      {chips.map((chip) => {
        const isActive = active === chip.key;
        return (
          <button
            key={chip.key || "all"}
            type="button"
            onClick={() => onPick(chip.key)}
            title={titleOf?.(chip.key)}
            aria-pressed={isActive}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
              isActive
                ? "border-transparent bg-[var(--color-brand-indigo)] text-white"
                : "border-[var(--border-card)] bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {chip.label}
            {mark && chip.key === mark.key ? (
              <span className={`text-[9px] font-semibold uppercase ${isActive ? "text-white/80" : "text-[var(--text-tertiary)]"}`}>{mark.label}</span>
            ) : null}
            <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${isActive ? "bg-white/25 text-white" : "bg-[var(--surface-soft)] text-[var(--text-tertiary)]"}`}>
              {chip.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
