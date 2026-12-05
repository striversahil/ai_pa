// providers.ts — provider-neutral form submission extraction.
//
// The ingestion branch must not know Tally. A provider contributes one
// extract() and the rest of the pipeline (source match, mapping, draft,
// promotion) is identical. Tally's payload is the only one shipped today.
import type { FieldSubmission, SubmissionField } from "./types";

export interface FormProvider {
  key: string;
  label: string;
  extract(payload: Record<string, any>): FieldSubmission | null;
}

function str(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function optionList(raw: unknown): Array<{ id: string; text: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ id: string; text: string }> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = str((item as any).id ?? (item as any).value ?? (item as any).key);
    const text = str((item as any).text ?? (item as any).label ?? (item as any).name ?? id);
    if (id || text) out.push({ id: id || text, text: text || id });
  }
  return out;
}

function resolveOptions(value: unknown, options: Array<{ id: string; text: string }>): string {
  if (Array.isArray(value)) {
    return value.map((v) => resolveOptions(v, options)).filter(Boolean).join(", ");
  }
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    const direct = str(object.text ?? object.label ?? object.name ?? object.id ?? object.value);
    if (direct) return direct;
    return "";
  }
  const text = str(value);
  if (!text) return "";
  return options.find((o) => o.id === text)?.text ?? text;
}

function fieldValue(field: Record<string, any>, options: Array<{ id: string; text: string }>): string {
  const type = str(field.type).toUpperCase();
  if (/FILE|UPLOAD|SIGNATURE|IMAGE|VIDEO/.test(type)) return "";
  const raw = field.value !== undefined ? field.value : field.values;
  return resolveOptions(raw, options).slice(0, 20_000);
}

function formFields(source: Record<string, any>): SubmissionField[] {
  const raw = source.fields;
  if (Array.isArray(raw)) {
    const out: SubmissionField[] = [];
    const used = new Set<string>();
    raw.forEach((row, i) => {
      if (!row || typeof row !== "object") return;
      const field = row as Record<string, any>;
      const options = optionList(field.options);
      const label = str(field.label ?? field.title ?? field.name) || "Field " + (i + 1);
      let key = str(field.key ?? field.id ?? field.name);
      if (!key) key = "field_" + (i + 1);
      let unique = key;
      let n = 2;
      while (used.has(unique)) unique = key + "_" + n++;
      used.add(unique);
      out.push({ key: unique, label, type: str(field.type) || "text", value: fieldValue(field, options), options });
    });
    return out;
  }
  if (raw && typeof raw === "object") {
    return Object.entries(raw).map(([key, value]) => ({
      key, label: key.replace(/[_-]+/g, " "), type: "text",
      value: resolveOptions(value, []).slice(0, 20_000),
    }));
  }
  return [];
}

function hash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i += 1) h = ((h << 5) + h + input.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}

function pickString(source: Record<string, any>, keys: string[]): string {
  for (const key of keys) {
    const value = key.split(".").reduce<any>((row, part) => (row == null ? row : row[part]), source);
    const text = str(value);
    if (text) return text;
  }
  return "";
}

function genericExtract(payload: Record<string, any>): FieldSubmission | null {
  const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
  const fields = formFields(data);
  if (fields.length === 0) return null;
  const formId = pickString(payload, ["data.formId", "formId", "data.form.id", "form.id"]);
  const formName = pickString(payload, ["data.formName", "formName", "data.form.name", "form.name"]);
  const externalSubmissionId = pickString(payload, [
    "data.submissionId", "data.responseId", "data.eventId",
    "submissionId", "responseId", "eventId", "id",
  ]);
  const submittedAt = pickString(payload, [
    "data.submittedAt", "data.createdAt", "data.completedAt",
    "submittedAt", "createdAt", "completedAt",
  ]) || new Date().toISOString();
  return {
    provider: "", formId, formName,
    externalSubmissionId: externalSubmissionId || "auto_" + hash(JSON.stringify(payload)),
    submittedAt, fields,
  };
}

function tallyExtract(payload: Record<string, any>): FieldSubmission | null {
  const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
  const fields = formFields(data);
  if (fields.length === 0) return null;
  const formId = pickString(payload, ["data.formId", "data.form.id"]);
  const formName = pickString(payload, ["data.formName", "data.form.name"]);
  const externalSubmissionId = pickString(payload, ["data.submissionId", "data.responseId", "data.eventId"]);
  const submittedAt = pickString(payload, ["data.submittedAt", "data.createdAt", "data.completedAt"])
    || new Date().toISOString();
  return {
    provider: "tally", formId, formName,
    externalSubmissionId: externalSubmissionId || "auto_" + hash(JSON.stringify(payload)),
    submittedAt, fields,
  };
}

const PROVIDERS: FormProvider[] = [
  { key: "tally", label: "Tally", extract: tallyExtract },
  { key: "custom", label: "Custom webhook", extract: genericExtract },
];

export function getFormProvider(key: string): FormProvider | null {
  return PROVIDERS.find((p) => p.key === String(key ?? "").toLowerCase()) ?? null;
}

export function listFormProviders(): Array<{ key: string; label: string }> {
  return PROVIDERS.map(({ key, label }) => ({ key, label }));
}

export function extractSubmission(provider: string, payload: Record<string, any>): FieldSubmission | null {
  const p = getFormProvider(provider);
  if (!p) return null;
  try {
    const out = p.extract(payload);
    return out ? { ...out, provider: p.key } : null;
  } catch {
    return null;
  }
}
