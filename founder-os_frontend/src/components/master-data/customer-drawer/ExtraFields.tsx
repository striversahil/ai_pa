"use client";

// ExtraFields — renders the Controller-authored additional-information schema
// (the UNION of a client's types) inside the customer drawer, in edit and
// read-only mode. Every control is typed by the schema: text, long text,
// number + unit, single/multi option, date, yes/no and repeatable rows.

import { ListChecks } from "lucide-react";
import type { CustomerFieldDef, CustomerSectionDef } from "@/master-data/types";
import { Field, inputClass } from "../ui";
import SectionCard from "./SectionCard";

type Values = Record<string, unknown>;

function show(v: unknown, f: CustomerFieldDef): string {
  if (f.type === "boolean") return v === true ? "Yes" : v === false ? "No" : "";
  if (f.type === "multiselect") return Array.isArray(v) ? v.join(", ") : String(v ?? "");
  if (v === null || v === undefined || v === "") return "";
  return f.unit ? `${v} ${f.unit}` : String(v);
}

function Plain({ value }: { value: string }) {
  return value ? (
    <span className="whitespace-pre-line break-words text-[13px] leading-relaxed text-zinc-900 dark:text-zinc-100">{value}</span>
  ) : (
    <span className="text-[13px] text-zinc-400 dark:text-zinc-500">—</span>
  );
}

function RowsField({
  f, rows, onChange, readOnly,
}: { f: CustomerFieldDef; rows: Values[]; onChange?: (rows: Values[]) => void; readOnly: boolean }) {
  const subs = f.fields ?? [];
  if (readOnly) {
    if (rows.length === 0) return <Plain value="" />;
    return (
      <div className="mt-1 space-y-2">
        {rows.map((row, i) => (
          <div key={i} className="rounded-[var(--radius-control)] border border-zinc-200 dark:border-zinc-800 bg-[var(--surface-soft)] px-3 py-2">
            <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Row {i + 1}</p>
            <div className="mt-1 grid gap-1 sm:grid-cols-2">
              {subs.map((sub) => (
                <p key={sub.key} className="text-xs text-zinc-600 dark:text-zinc-300">
                  <span className="text-zinc-400 dark:text-zinc-500">{sub.label}: </span>
                  {show(row[sub.key], sub) || "—"}
                </p>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }
  const setRow = (i: number, key: string, value: string) => {
    const next = rows.map((r, j) => (j === i ? { ...r, [key]: value } : r));
    onChange?.(next);
  };
  return (
    <div className="space-y-2">
      {rows.map((row, i) => (
        <div key={i} className="rounded-[var(--radius-control)] border border-zinc-200 dark:border-zinc-800 bg-[var(--surface-soft)] px-3 py-2">
          <div className="mb-1 flex items-center justify-between gap-2">
            <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Row {i + 1}</p>
            <button type="button" onClick={() => onChange?.(rows.filter((_, j) => j !== i))}
              className="text-[10px] font-semibold text-rose-600 hover:underline dark:text-rose-400">Remove</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {subs.map((sub) => (
              <label key={sub.key} className="block">
                <span className="mb-0.5 block text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">{sub.label}</span>
                <input className={inputClass} type={sub.type === "number" ? "number" : sub.type === "date" ? "date" : "text"}
                  value={String(row[sub.key] ?? "")} onChange={(e) => setRow(i, sub.key, e.target.value)} />
              </label>
            ))}
          </div>
        </div>
      ))}
      <button type="button" onClick={() => onChange?.([...rows, {}])}
        className="rounded-[var(--radius-control)] border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-[11px] font-semibold text-indigo-600 hover:bg-indigo-50 dark:border-zinc-700 dark:text-indigo-400 dark:hover:bg-indigo-500/10">
        + Add row
      </button>
    </div>
  );
}

function ScalarField({
  f, value, onChange, readOnly,
}: { f: CustomerFieldDef; value: unknown; onChange?: (v: unknown) => void; readOnly: boolean }) {
  if (readOnly) {
    if (f.type === "rows") return null;
    return <Plain value={show(value, f)} />;
  }
  if (f.type === "textarea") {
    return <textarea rows={3} className={inputClass} value={String(value ?? "")} onChange={(e) => onChange?.(e.target.value)} />;
  }
  if (f.type === "number" || f.type === "date") {
    return (
      <div className="flex items-center gap-2">
        <input className={inputClass} type={f.type === "number" ? "number" : "date"} step={f.type === "number" ? "any" : undefined}
          value={String(value ?? "")} onChange={(e) => onChange?.(e.target.value)} />
        {f.unit && <span className="shrink-0 text-[10px] text-zinc-400 dark:text-zinc-500">{f.unit}</span>}
      </div>
    );
  }
  if (f.type === "boolean") {
    const v = value === true ? "yes" : value === false ? "no" : "";
    return (
      <select className={inputClass} value={v} onChange={(e) => onChange?.(e.target.value === "" ? "" : e.target.value === "yes")}>
        <option value="">—</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    );
  }
  if (f.type === "select") {
    return (
      <select className={inputClass} value={String(value ?? "")} onChange={(e) => onChange?.(e.target.value)}>
        <option value="">—</option>
        {(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  if (f.type === "multiselect") {
    const list = Array.isArray(value) ? value.map(String) : [];
    return (
      <div className="flex flex-wrap gap-1.5">
        {(f.options ?? []).map((o) => {
          const on = list.some((x) => x.toLowerCase() === o.toLowerCase());
          return (
            <button key={o} type="button"
              onClick={() => onChange?.(on ? list.filter((x) => x.toLowerCase() !== o.toLowerCase()) : [...list, o])}
              className={on
                ? "rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300"
                : "rounded-full border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"}>
              {o}
            </button>
          );
        })}
      </div>
    );
  }
  return <input className={inputClass} value={String(value ?? "")} onChange={(e) => onChange?.(e.target.value)} />;
}

export default function ExtraFields({
  sections, values, onChange, readOnly = false,
}: {
  sections: CustomerSectionDef[];
  values: Values;
  onChange?: (next: Values) => void;
  readOnly?: boolean;
}) {
  if (sections.length === 0) return null;
  const setValue = (key: string, v: unknown) => onChange?.({ ...values, [key]: v });
  return (
    <SectionCard
      icon={ListChecks}
      title="Industry Details"
      hint={readOnly
        ? "Client-type fields collected by field staff"
        : "Optional in Customer Master — collected in the field-staff form"}
    >
      <div className="space-y-4">
        {sections.map((sec) => (
          <div key={sec.key}>
            <h4 className="mb-2 border-b border-zinc-100 pb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              {sec.title}
            </h4>
            <div className="grid gap-x-5 gap-y-3.5 sm:grid-cols-2">
              {sec.fields.map((f) => (
                readOnly ? (
                  <div key={f.key} className={f.type === "rows" || f.type === "textarea" ? "sm:col-span-2" : undefined}>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{f.label}</p>
                    <div className="mt-0.5">
                      {f.type === "rows" ? (
                        <RowsField f={f} rows={Array.isArray(values[f.key]) ? (values[f.key] as Values[]) : []} readOnly />
                      ) : (
                        <ScalarField f={f} value={values[f.key]} readOnly />
                      )}
                    </div>
                  </div>
                ) : (
                  <Field key={f.key} label={f.label} hint={f.help || undefined}
                    className={f.type === "rows" || f.type === "textarea" ? "sm:col-span-2" : undefined}>
                    {f.type === "rows" ? (
                      <RowsField f={f} rows={Array.isArray(values[f.key]) ? (values[f.key] as Values[]) : []}
                        readOnly={false} onChange={(rows) => setValue(f.key, rows)} />
                    ) : (
                      <ScalarField f={f} value={values[f.key]} readOnly={false}
                        onChange={(v) => setValue(f.key, v)} />
                    )}
                  </Field>
                )
              ))}
              {sec.fields.length === 0 && <p className="text-[12px] text-zinc-400 dark:text-zinc-500">No fields in this section yet.</p>}
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}