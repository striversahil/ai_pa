"use client";

// FilterPopover — the ONE filter menu for list surfaces (2026-12-21).
//
// Replaces rows of pill filters with one Filters button + popover matching the
// Quotes design: Status single-select radios, multi-select facet groups
// (regions / business units) with counts, active chips, Reset all and locally
// saved views. Server enforcement stays in the route/query layer; this file is
// presentation + selection only.
import React, { useState } from "react";
import { Bookmark, Check, ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import Popover from "./Popover";

export interface FilterOption {
  key: string;
  label: string;
  count?: number;
  title?: string;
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
}

export interface ActiveChip {
  key: string;
  label: string;
  onRemove: () => void;
}

export function ActiveFilterChips({ chips, onClearAll }: { chips: ActiveChip[]; onClearAll: () => void }) {
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className="font-semibold text-zinc-500 dark:text-zinc-400">Active:</span>
      {chips.map((chip) => (
        <span
          key={chip.key}
          className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-semibold text-amber-700 dark:text-amber-300"
        >
          {chip.label}
          <button
            type="button"
            onClick={chip.onRemove}
            aria-label={`Remove ${chip.label} filter`}
            className="rounded-full p-0.5 text-amber-600/80 hover:bg-amber-500/20 hover:text-amber-800 dark:text-amber-300"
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

export function FilterPopover({
  title,
  subtitle,
  triggerLabel = "Filters",
  statusLabel = "Status",
  statusOptions,
  statusValue,
  onStatusChange,
  groups,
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
      widthClass="w-[560px] max-w-[92vw]"
      trigger={
        <button
          type="button"
          aria-expanded={open}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-sm transition-colors ${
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
      <div className="max-h-[72vh] overflow-y-auto">
        <div className="border-b border-zinc-100 px-4 pb-3 pt-4 dark:border-zinc-800">
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">{subtitle}</p> : null}
        </div>

        <div className={`grid gap-3 p-4 ${showStatus ? "md:grid-cols-2" : ""}`}>
          {showStatus ? (
          <section className="rounded-xl border border-zinc-100 p-3 dark:border-zinc-800/80">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{statusLabel}</span>
              <span className="text-[10px] text-zinc-400">Single select</span>
            </div>
            <div className="space-y-1">
              {statusOptions!.map((opt) => {
                const active = statusValue === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onStatusChange?.(opt.key)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? "bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                        : "text-zinc-600 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800/60"
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                        active ? "border-indigo-600" : "border-zinc-300 dark:border-zinc-600"
                      }`}
                    >
                      {active ? <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                    {opt.count !== undefined ? (
                      <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                        {opt.count}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
          ) : null}

          {groups.map((group) => {
            const allSelected = group.selected.length === 0;
            const toggle = (key: string) => {
              if (group.selected.includes(key)) group.onChange(group.selected.filter((k) => k !== key));
              else group.onChange([...group.selected, key]);
            };
            return (
              <section key={group.key} className="rounded-xl border border-zinc-100 p-3 dark:border-zinc-800/80">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{group.label}</span>
                  <span className="text-[10px] text-zinc-400">Multi-select</span>
                </div>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => group.onChange([])}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                      allSelected
                        ? "bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                        : "text-zinc-600 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800/60"
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                        allSelected ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300 dark:border-zinc-600"
                      }`}
                    >
                      {allSelected ? <Check className="h-2.5 w-2.5" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">All {group.label.toLowerCase()}</span>
                    {group.options.length > 0 ? (
                      <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                        {group.options.reduce((sum, o) => sum + (o.count ?? 0), 0)}
                      </span>
                    ) : null}
                  </button>
                  {group.options.map((opt) => {
                    const active = group.selected.includes(opt.key);
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        title={opt.title}
                        onClick={() => toggle(opt.key)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                          active
                            ? "bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                            : "text-zinc-600 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800/60"
                        }`}
                      >
                        <span
                          className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                            active ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300 dark:border-zinc-600"
                          }`}
                        >
                          {active ? <Check className="h-2.5 w-2.5" /> : null}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                        {opt.count !== undefined ? (
                          <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                            {opt.count}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        {savedViews.length > 0 ? (
          <div className="border-t border-zinc-100 px-4 py-2.5 dark:border-zinc-800">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Saved views</p>
            <div className="flex flex-wrap gap-1.5">
              {savedViews.map((v) => (
                <span
                  key={v.id}
                  className="inline-flex items-center gap-1 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-semibold text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-300"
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

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 px-4 py-3 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => { onReset(); }}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset all
          </button>
          {onSaveView ? (
            saving ? (
              <div className="flex items-center gap-1.5">
                <input
                  autoFocus
                  value={saveLabel}
                  onChange={(e) => setSaveLabel(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setSaving(false); }}
                  placeholder="View name"
                  className="w-36 rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
                <button type="button" onClick={save} className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500">
                  Save
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSaving(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 px-3 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-indigo-500/40 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
              >
                <Bookmark className="h-3.5 w-3.5" />
                Save current view
              </button>
            )
          ) : null}
        </div>
      </div>
    </Popover>
  );
}
