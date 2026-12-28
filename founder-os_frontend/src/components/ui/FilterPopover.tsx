"use client";

// FilterPopover — the ONE filter menu for list surfaces (2026-12-21; compact
// layout 2026-12-28). One Filters button + compact popover: optional Status
// single-select, multi-select facet groups as dense chips with counts, active
// chips, Reset all and locally saved views. Server enforcement stays in the
// route/query layer; this file is presentation + selection only.
import React, { useState } from "react";
import { ArrowUpDown, Bookmark, Check, ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import Popover from "./Popover";

export interface FilterOption {
  key: string;
  label: string;
  count?: number;
  title?: string;
  /** Optional colour class for the option chip (e.g. segment palette). */
  pillClass?: string;
}

export interface FilterStatusOption {
  key: string;
  label: string;
  count?: number;
}

export interface FilterGroup {
  key: string;
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}

export interface SavedFilterView {
  id: string;
  label: string;
  status: string;
  groups: Record<string, string[]>;
  /** Surface-specific extras (e.g. quote sort/value/date). */
  meta?: Record<string, unknown>;
}

export interface FilterSortControl {
  options: Array<{ key: string; label: string }>;
  value: string;
  onChange: (key: string) => void;
  onReverse?: () => void;
  reverseDisabled?: boolean;
}

export interface ActiveChip {
  key: string;
  label: string;
  onRemove: () => void;
  /** Optional colour class for the chip (defaults to amber). */
  pillClass?: string;
}

export function ActiveFilterChips({ chips, onClearAll }: { chips: ActiveChip[]; onClearAll: () => void }) {
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className="font-semibold text-zinc-500 dark:text-zinc-400">Active:</span>
      {chips.map((chip) => (
        <span
          key={chip.key}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold ${
            chip.pillClass || "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          }`}
        >
          {chip.label}
          <button
            type="button"
            onClick={chip.onRemove}
            aria-label={`Remove ${chip.label} filter`}
            className="rounded-full p-0.5 opacity-75 hover:opacity-100"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={onClearAll}
        className="ml-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
      >
        Clear all
      </button>
    </div>
  );
}

function OptionChip({
  label, count, title, active, pillClass, onClick,
}: {
  label: string;
  count?: number;
  title?: string;
  active: boolean;
  pillClass?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold leading-none transition-colors ${
        active
          ? pillClass
            ? `${pillClass} ring-1 ring-inset ring-current`
            : "border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-500/50 dark:bg-indigo-950/40 dark:text-indigo-300"
          : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-300 dark:hover:bg-zinc-800/60"
      }`}
    >
      {active ? <Check className="h-2.5 w-2.5 shrink-0" aria-hidden /> : null}
      <span className="truncate">{label}</span>
      {count !== undefined ? (
        <span className="rounded bg-black/5 px-1 py-0.5 text-[9px] font-bold tabular-nums opacity-80 dark:bg-white/10">
          {count}
        </span>
      ) : null}
    </button>
  );
}

export function FilterPopover({
  title,
  subtitle,
  triggerLabel = "Filters",
  statusLabel = "Status",
  statusOptions,
  statusValue,
  onStatusChange,
  groups,
  sort,
  extra,
  activeCount,
  onReset,
  onSaveView,
  savedViews = [],
  onApplyView,
  onDeleteView,
}: {
  title: string;
  subtitle?: string;
  triggerLabel?: string;
  statusLabel?: string;
  statusOptions?: FilterStatusOption[];
  statusValue?: string;
  onStatusChange?: (key: string) => void;
  groups: FilterGroup[];
  /** Optional sort control (select + one-click reverse). */
  sort?: FilterSortControl;
  /** Optional surface-specific controls rendered after the groups. */
  extra?: React.ReactNode;
  activeCount: number;
  onReset: () => void;
  onSaveView?: (label: string) => void;
  savedViews?: SavedFilterView[];
  onApplyView?: (view: SavedFilterView) => void;
  onDeleteView?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveLabel, setSaveLabel] = useState("");

  const save = () => {
    const label = saveLabel.trim() || `${statusOptions?.find((s) => s.key === statusValue)?.label ?? "View"} view`;
    onSaveView?.(label);
    setSaving(false);
    setSaveLabel("");
  };
  const showStatus = !!(statusOptions?.length && onStatusChange);

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="left"
      widthClass="w-[380px] max-w-[94vw]"
      trigger={
        <button
          type="button"
          aria-expanded={open}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-sm transition-colors ${
            open || activeCount > 0
              ? "border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-500/50 dark:bg-indigo-950/40 dark:text-indigo-300"
              : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {triggerLabel}
          {activeCount > 0 ? (
            <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">{activeCount}</span>
          ) : null}
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      }
    >
      <div className="max-h-[58vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-2 border-b border-zinc-100 px-3 py-2 dark:border-zinc-800">
          <div className="min-w-0">
            <h3 className="truncate text-xs font-bold text-zinc-900 dark:text-zinc-100">{title}</h3>
            {subtitle ? <p className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">{subtitle}</p> : null}
          </div>
        </div>

        <div className="space-y-2 p-2.5">
          {showStatus ? (
            <section className="rounded-lg border border-zinc-100 p-2 dark:border-zinc-800/80">
              <div className="mb-1.5 text-[9px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{statusLabel}</div>
              <div className="flex flex-wrap gap-1">
                {statusOptions!.map((opt) => (
                  <OptionChip
                    key={opt.key}
                    label={opt.label}
                    count={opt.count}
                    active={statusValue === opt.key}
                    onClick={() => onStatusChange?.(opt.key)}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {sort ? (
            <section className="rounded-lg border border-zinc-100 p-2 dark:border-zinc-800/80">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Sort</span>
                {sort.onReverse ? (
                  <button
                    type="button"
                    onClick={sort.onReverse}
                    disabled={sort.reverseDisabled}
                    title="Reverse sort direction"
                    aria-label="Reverse sort direction"
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-1.5 py-0.5 text-[9px] font-bold text-zinc-500 hover:border-indigo-300 hover:text-indigo-600 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
                  >
                    <ArrowUpDown className="h-2.5 w-2.5" />
                    Reverse
                  </button>
                ) : null}
              </div>
              <select
                value={sort.value}
                onChange={(e) => sort.onChange(e.target.value)}
                aria-label="Sort quotes"
                className="w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-700 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {sort.options.map((o) => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </select>
            </section>
          ) : null}

          {groups.map((group) => {
            const allSelected = group.selected.length === 0;
            const toggle = (key: string) => {
              if (group.selected.includes(key)) group.onChange(group.selected.filter((k) => k !== key));
              else group.onChange([...group.selected, key]);
            };
            const total = group.options.reduce((sum, o) => sum + (o.count ?? 0), 0);
            return (
              <section key={group.key} className="rounded-lg border border-zinc-100 p-2 dark:border-zinc-800/80">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{group.label}</span>
                  <span className="text-[9px] text-zinc-400">Multi-select</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  <OptionChip
                    label={`All ${group.label.toLowerCase()}`}
                    count={group.options.length > 0 ? total : undefined}
                    active={allSelected}
                    onClick={() => group.onChange([])}
                  />
                  {group.options.map((opt) => (
                    <OptionChip
                      key={opt.key}
                      label={opt.label}
                      title={opt.title}
                      count={opt.count}
                      pillClass={opt.pillClass}
                      active={group.selected.includes(opt.key)}
                      onClick={() => toggle(opt.key)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
          {extra}
        </div>

        {savedViews.length > 0 ? (
          <div className="border-t border-zinc-100 px-3 py-2 dark:border-zinc-800">
            <p className="mb-1 text-[9px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Saved views</p>
            <div className="flex flex-wrap gap-1">
              {savedViews.map((v) => (
                <span
                  key={v.id}
                  className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300"
                >
                  <button type="button" onClick={() => { onApplyView?.(v); setOpen(false); }} className="hover:text-indigo-600 dark:hover:text-indigo-400">
                    {v.label}
                  </button>
                  {onDeleteView ? (
                    <button
                      type="button"
                      onClick={() => onDeleteView(v.id)}
                      aria-label={`Delete saved view ${v.label}`}
                      className="rounded-full p-0.5 text-zinc-400 hover:text-rose-500"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 px-3 py-2 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => { onReset(); }}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RotateCcw className="h-3 w-3" />
            Reset all
          </button>
          {onSaveView ? (
            saving ? (
              <div className="flex items-center gap-1">
                <input
                  autoFocus
                  value={saveLabel}
                  onChange={(e) => setSaveLabel(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setSaving(false); }}
                  placeholder="View name"
                  className="w-28 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
                <button type="button" onClick={save} className="rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500">
                  Save
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSaving(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 px-2 py-1 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
              >
                <Bookmark className="h-3 w-3" />
                Save current view
              </button>
            )
          ) : null}
        </div>
      </div>
    </Popover>
  );
}
