"use client";

// SchemaEditor — the sections + typed fields of ONE client type. Fully
// Controller-owned: sections, field kinds (text/textarea/number+unit, single/
// multi option, date, yes/no, repeatable rows with subfields), required flags,
// min/max. The server (modules/master-data/customer-schema.ts) validates this
// same shape on save and again on every customer answer.

import type { CustomerSectionDef, CustomerFieldDef } from "@/master-data/types";
import { blankSection, inputClass, moveField, setField, setSection } from "./helpers";
import FieldEditor from "./FieldEditor";

export default function SchemaEditor({
  sections, onChange,
}: {
  sections: CustomerSectionDef[];
  onChange: (next: CustomerSectionDef[]) => void;
}) {
  const setSec = (i: number, p: Partial<CustomerSectionDef>) => onChange(setSection(sections, i, { ...sections[i], ...p }));
  const setFld = (si: number, fi: number, f: CustomerFieldDef) => onChange(setField(sections, si, fi, f));
  const removeFld = (si: number, fi: number) =>
    onChange(setSection(sections, si, { ...sections[si], fields: sections[si].fields.filter((_, j) => j !== fi) }));
  const moveFld = (si: number, fi: number, dir: -1 | 1) => onChange(moveField(sections, si, fi, dir));
  const removeSec = (i: number) => onChange(sections.filter((_, j) => j !== i));
  const moveSec = (i: number, dir: -1 | 1) => {
    const to = i + dir;
    if (to < 0 || to >= sections.length) return;
    const next = [...sections];
    const tmp = next[i];
    next[i] = next[to];
    next[to] = tmp;
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Sections</p>
        <button type="button" onClick={() => onChange([...sections, blankSection(sections.length)])}
          className="rounded-[var(--radius-control)] border border-zinc-200 px-2.5 py-1 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-zinc-800 dark:text-indigo-400 dark:hover:bg-indigo-500/10">
          + Add section
        </button>
      </div>
      {sections.length === 0 && (
        <p className="rounded-xl border border-dashed border-zinc-200 px-3 py-2 text-[11px] text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
          No sections yet — add one to start asking this client type for details.
        </p>
      )}
      {sections.map((sec, si) => (
        <div key={si} className="rounded-2xl border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-[10rem] flex-1">
              <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Heading</span>
              <input className={inputClass} value={sec.title} onChange={(e) => setSec(si, { title: e.target.value })} placeholder="Client factory details" maxLength={80} />
            </label>
            <label className="block min-w-[8rem] flex-1">
              <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Section key</span>
              <input className={inputClass} value={sec.key} onChange={(e) => setSec(si, { key: e.target.value.toLowerCase() })} placeholder="client_factory" maxLength={40} />
            </label>
            <div className="flex items-center gap-1 pb-0.5">
              <button type="button" onClick={() => moveSec(si, -1)} title="Move up" className="px-1 text-[11px] font-bold text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">↑</button>
              <button type="button" onClick={() => moveSec(si, 1)} title="Move down" className="px-1 text-[11px] font-bold text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">↓</button>
              <button type="button" onClick={() => removeSec(si)} title="Remove section" className="px-1 text-[11px] font-bold text-rose-500 hover:text-rose-600">×</button>
            </div>
          </div>
          <div className="mt-2 space-y-1.5">
            {sec.fields.map((f, fi) => (
              <FieldEditor key={fi} field={f} allowRows
                onChange={(next) => setFld(si, fi, next)}
                onRemove={() => removeFld(si, fi)}
                onMove={(dir) => moveFld(si, fi, dir)} />
            ))}
            <button type="button" onClick={() => setSec(si, { fields: [...sec.fields, { key: "field_" + Math.random().toString(36).slice(2, 8), label: "New field", type: "text", required: false }] })}
              className="text-[10px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400">+ Add field</button>
          </div>
        </div>
      ))}
    </div>
  );
}
