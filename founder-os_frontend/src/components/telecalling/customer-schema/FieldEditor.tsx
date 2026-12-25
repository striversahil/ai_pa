"use client";

// FieldEditor — one Controller-authored field row. Type controls which inputs
// show (options for select/multiselect, unit + min/max for number, subfields
// for repeatable rows). The schema validator is the server's; this editor only
// shapes the JSON it sends.

import { useState } from "react";
import type { CustomerFieldDef, CustomerFieldType } from "@/master-data/types";
import { FIELD_TYPES, blankSubfield, inputClass } from "./helpers";

export default function FieldEditor({
  field, allowRows, onChange, onRemove, onMove,
}: {
  field: CustomerFieldDef;
  allowRows: boolean;
  onChange: (next: CustomerFieldDef) => void;
  onRemove: () => void;
  onMove?: (dir: -1 | 1) => void;
}) {
  const [open, setOpen] = useState(false);
  const set = (p: Partial<CustomerFieldDef>) => onChange({ ...field, ...p });
  const types = allowRows ? FIELD_TYPES : FIELD_TYPES.filter((t) => t.value !== "rows");
  const setType = (raw: string) => {
    const type = raw as CustomerFieldType;
    const next: CustomerFieldDef = { ...field, type };
    delete next.options;
    delete next.min;
    delete next.max;
    delete next.unit;
    delete next.fields;
    if (type === "select" || type === "multiselect") next.options = field.options?.length ? field.options : ["Option 1", "Option 2"];
    if (type === "number") { next.unit = field.unit ?? ""; }
    if (type === "rows") next.fields = field.fields?.length ? field.fields : [blankSubfield()];
    onChange(next);
  };
  const subfields = field.fields ?? [];
  const setSub = (i: number, p: Partial<CustomerFieldDef>) =>
    set({ fields: subfields.map((s, j) => (j === i ? { ...s, ...p } : s)) });

  return (
    <div className="rounded-[var(--radius-control)] border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center gap-2 px-3 py-1.5">
        <button type="button" onClick={() => setOpen((v) => !v)} className="min-w-0 flex-1 text-left" title="Edit this field">
          <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-100">{field.label || "(unlabelled)"}</span>
          <span className="ml-2 text-[10px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">{field.type}{field.required ? " · required" : ""}</span>
          <span className="ml-2 font-mono text-[10px] text-zinc-400 dark:text-zinc-500">{field.key}</span>
        </button>
        {onMove && (
          <>
            <button type="button" onClick={() => onMove(-1)} title="Move up" className="px-1 text-[11px] font-bold text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">↑</button>
            <button type="button" onClick={() => onMove(1)} title="Move down" className="px-1 text-[11px] font-bold text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">↓</button>
          </>
        )}
        <button type="button" onClick={onRemove} title="Remove field" className="px-1 text-[11px] font-bold text-rose-500 hover:text-rose-600">×</button>
      </div>
      {open && (
        <div className="grid gap-2 border-t border-zinc-200 px-3 py-2 sm:grid-cols-2 dark:border-zinc-800">
          <label className="block">
            <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Label</span>
            <input className={inputClass} value={field.label} onChange={(e) => set({ label: e.target.value })} maxLength={80} />
          </label>
          <label className="block">
            <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Key (a–z, 0–9, _)</span>
            <input className={inputClass} value={field.key} onChange={(e) => set({ key: e.target.value.toLowerCase() })} maxLength={40} />
          </label>
          <label className="block">
            <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Type</span>
            <select className={inputClass} value={field.type} onChange={(e) => setType(e.target.value)}>
              {types.map((t) => <option key={t.value} value={t.value}>{t.label} — {t.hint}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 pt-4 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
            <input type="checkbox" checked={field.required} onChange={(e) => set({ required: e.target.checked })} className="h-3.5 w-3.5 accent-indigo-600" />
            Required in field staff form
          </label>
          {(field.type === "number" || field.type === "text" || field.type === "textarea") && (
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Unit (display only)</span>
              <input className={inputClass} value={field.unit ?? ""} onChange={(e) => set({ unit: e.target.value })} placeholder="ton/day, mm, ft…" maxLength={24} />
            </label>
          )}
          {field.type === "number" && (
            <>
              <label className="block">
                <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Minimum</span>
                <input className={inputClass} type="number" value={field.min ?? ""} onChange={(e) => set({ min: e.target.value === "" ? null : Number(e.target.value) })} />
              </label>
              <label className="block">
                <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Maximum</span>
                <input className={inputClass} type="number" value={field.max ?? ""} onChange={(e) => set({ max: e.target.value === "" ? null : Number(e.target.value) })} />
              </label>
            </>
          )}
          {(field.type === "select" || field.type === "multiselect") && (
            <label className="block sm:col-span-2">
              <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Options — one per line</span>
              <textarea rows={3} className={inputClass} value={(field.options ?? []).join("\n")}
                onChange={(e) => set({ options: e.target.value.split("\n").map((s) => s.trim()).filter(Boolean) })} />
            </label>
          )}
          <label className="block sm:col-span-2">
            <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Help text (optional)</span>
            <input className={inputClass} value={field.help ?? ""} onChange={(e) => set({ help: e.target.value })} maxLength={200} />
          </label>
          {field.type === "rows" && (
            <div className="space-y-2 sm:col-span-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Row subfields</span>
                <button type="button" onClick={() => set({ fields: [...subfields, blankSubfield()] })} className="text-[10px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400">+ Add subfield</button>
              </div>
              {subfields.map((sub, i) => (
                <div key={i} className="grid gap-2 rounded-lg border border-zinc-200 p-2 sm:grid-cols-4 dark:border-zinc-800">
                  <input className={inputClass} value={sub.label} placeholder="Label" onChange={(e) => setSub(i, { label: e.target.value })} maxLength={80} />
                  <input className={inputClass} value={sub.key} placeholder="key" onChange={(e) => setSub(i, { key: e.target.value.toLowerCase() })} maxLength={40} />
                  <select className={inputClass} value={sub.type} onChange={(e) => setSub(i, { type: e.target.value as CustomerFieldType })}>
                    {FIELD_TYPES.filter((t) => t.value !== "rows").map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  <div className="flex items-center gap-2">
                    <label className="flex flex-1 items-center gap-1 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                      <input type="checkbox" checked={sub.required} onChange={(e) => setSub(i, { required: e.target.checked })} className="h-3 w-3 accent-indigo-600" />
                      Required
                    </label>
                    <button type="button" onClick={() => set({ fields: subfields.filter((_, j) => j !== i) })} className="text-[11px] font-bold text-rose-500">×</button>
                  </div>
                  {sub.type === "select" && (
                    <input className={inputClass + " sm:col-span-4"} value={(sub.options ?? []).join(", ")} placeholder="Options, comma separated"
                      onChange={(e) => setSub(i, { options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
