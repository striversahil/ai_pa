// helpers.ts — pure state helpers for the Controller's per-type schema editor.
//
// A schema is ONE client type → sections → typed fields (with an optional
// repeatable `rows` field). Keys are lower_snake and must stay unique inside a
// type; the worker re-validates everything (modules/master-data/
// customer-schema.ts) so a bad key/option is a 400 naming the field.

import type { CustomerFieldDef, CustomerFieldType, CustomerSectionDef } from "@/master-data/types";

export const inputClass =
  "w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-100";

export const FIELD_TYPES: Array<{ value: CustomerFieldType; label: string; hint: string }> = [
  { value: "text", label: "Short text", hint: "One line" },
  { value: "textarea", label: "Long text", hint: "Multi-line notes" },
  { value: "number", label: "Number", hint: "With optional unit + min/max" },
  { value: "select", label: "Single option", hint: "One of a fixed list" },
  { value: "multiselect", label: "Multiple options", hint: "Pick any of a fixed list" },
  { value: "date", label: "Date", hint: "YYYY-MM-DD" },
  { value: "boolean", label: "Yes / No", hint: "Two-state flag" },
  { value: "rows", label: "Repeatable rows", hint: "A group of subfields, add as many rows as needed" },
];

function randomKey(prefix: string): string {
  return prefix + "_" + Math.random().toString(36).slice(2, 8);
}

export function blankField(type: CustomerFieldType = "text"): CustomerFieldDef {
  const field: CustomerFieldDef = { key: randomKey("field"), label: "New field", type, required: false };
  if (type === "select" || type === "multiselect") field.options = ["Option 1", "Option 2"];
  if (type === "rows") field.fields = [blankSubfield()];
  return field;
}

export function blankSubfield(): CustomerFieldDef {
  return { key: randomKey("sub"), label: "New subfield", type: "text", required: false };
}

export function blankSection(index: number): CustomerSectionDef {
  return { key: "section_" + (index + 1), title: "New section", fields: [blankField()] };
}

export function setSection(sections: CustomerSectionDef[], i: number, section: CustomerSectionDef): CustomerSectionDef[] {
  return sections.map((s, j) => (j === i ? section : s));
}

export function setField(sections: CustomerSectionDef[], si: number, fi: number, field: CustomerFieldDef): CustomerSectionDef[] {
  return sections.map((s, j) => (j !== si ? s : { ...s, fields: s.fields.map((f, k) => (k === fi ? field : f)) }));
}

/** Move a field within its section — the drawer renders fields in this order. */
export function moveField(sections: CustomerSectionDef[], si: number, fi: number, dir: -1 | 1): CustomerSectionDef[] {
  const list = sections[si]?.fields ?? [];
  const to = fi + dir;
  if (!list[fi] || to < 0 || to >= list.length) return sections;
  const fields = [...list];
  const tmp = fields[fi];
  fields[fi] = fields[to];
  fields[to] = tmp;
  return setSection(sections, si, { ...sections[si], fields });
}
