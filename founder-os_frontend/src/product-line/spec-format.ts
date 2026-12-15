// spec-format.ts — the small conversions the spec editor + quote forms keep
// re-deriving: stored enum JSON, stored default JSON, their display strings,
// and the human label for a spec type. One home so the dashboard and the quote
// drawers cannot drift.
//
// Founder wording (2026-12-15): the multi-pick `array` type is shown as
// "choice" and a `string` as "text". The STORED type stays `array` / `string`
// (the KYP schema, the validator and the spec index all key off those).

/** Human label for a stored spec type (never changes the stored value). */
export const SPEC_TYPE_LABEL: Record<string, string> = {
  string: "text",
  number: "number",
  integer: "whole number",
  boolean: "yes / no",
  array: "choice",
};

export function typeLabel(t: string | null | undefined): string {
  const key = String(t ?? "string");
  return SPEC_TYPE_LABEL[key] ?? key;
}

/** Options for a type picker: stored value + the label to show. */
export const SPEC_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "string", label: "text" },
  { value: "number", label: "number" },
  { value: "integer", label: "whole number" },
  { value: "boolean", label: "yes / no" },
  { value: "array", label: "choice (multi-pick)" },
];

/** `enumJson` column → display string ("GG, XXX"). */
export function enumText(enumJson?: string | null): string {
  if (!enumJson) return "";
  try {
    const v = JSON.parse(enumJson);
    return Array.isArray(v) ? v.join(", ") : String(v);
  } catch {
    return String(enumJson);
  }
}

/** `enumJson` column → members. */
export function enumList(enumJson?: string | null): string[] {
  const t = enumText(enumJson);
  return t ? t.split(",").map((s) => s.trim()).filter(Boolean) : [];
}

/** A stored default is JSON text (`"pu"`, `1`, `true`). */
export function defaultText(raw: string | null | undefined): string {
  if (raw === null || raw === undefined || raw === "") return "";
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.join(", ") : String(v);
  } catch {
    return String(raw);
  }
}

/** A new quote starts here: the row's stored default, else the catalogue's. */
export function defaultOf(
  row: { defaultValue?: string | null },
  prop?: { default?: string | number | boolean } | null,
): string {
  return defaultText(row.defaultValue ?? (prop?.default != null ? JSON.stringify(prop.default) : null));
}