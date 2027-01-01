// parse.ts — pure mapping from a provider submission to a review draft.
//
// No database, no HTTP. Ingestion stores exactly what this returns so a
// mapping edit later can never rewrite a draft already awaiting review.
import {
  DRAFT_FIELDS, REGION_CODES, isDraftField,
  type DraftField, type ExtraAnswer, type FieldMapping, type FieldSubmission,
  type MappingTransform,
} from "./types";

export interface MappedSubmission {
  mapped: Record<string, string>;
  extra: ExtraAnswer[];
  regionRaw: string;
  region: string;
  day: string;
  errors: string[];
}

function text(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(", ");
  return String(value).trim();
}

export function normalizeDay(raw: unknown): string {
  const value = text(raw);
  if (!value) return "";
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
  const dmy = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/.exec(value);
  if (dmy) return dmy[3] + "-" + dmy[2].padStart(2, "0") + "-" + dmy[1].padStart(2, "0");
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

export function normalizeFieldRegion(raw: unknown): string {
  const value = text(raw).toUpperCase().replace(/\s+/g, " ");
  if (!value) return "";
  const direct = REGION_CODES.find((code) => value === code || value.startsWith(code + " "));
  if (direct) return direct;
  if (/NORTH/.test(value)) return "R1";
  if (/CENTRAL/.test(value)) return "R2";
  if (/EAST/.test(value)) return "R3";
  if (/WEST|SOUTH/.test(value)) return "R4";
  return "";
}

export function transformValue(raw: string, transform: MappingTransform): { value: string; error: string } {
  const value = text(raw);
  if (!value) return { value: "", error: "" };
  if (transform === "date") {
    const day = normalizeDay(value);
    return day ? { value: day, error: "" } : { value, error: "not a readable date" };
  }
  if (transform === "number" || transform === "integer") {
    const cleaned = value.replace(/,/g, "").replace(/[^0-9.+-]/g, "");
    if (!cleaned || !Number.isFinite(Number(cleaned))) return { value, error: "not a number" };
    return { value: transform === "integer" ? String(Math.trunc(Number(cleaned))) : String(Number(cleaned)), error: "" };
  }
  if (transform === "phone") {
    return { value: value.replace(/[^0-9+]/g, "").slice(0, 40), error: "" };
  }
  if (transform === "email") {
    return /^[^\s@]+@[^\s@]+$/.test(value) ? { value, error: "" } : { value, error: "not an e-mail" };
  }
  return { value, error: "" };
}

function draftFieldOf(mapping: FieldMapping): DraftField | "" {
  return isDraftField(mapping.draftField) ? mapping.draftField : "";
}

export function mapSubmission(submission: FieldSubmission, mapping: FieldMapping[]): MappedSubmission {
  const byKey = new Map(submission.fields.map((field) => [field.key, field]));
  const mapped: Record<string, string> = {};
  const extra: ExtraAnswer[] = [];
  const errors: string[] = [];
  const mappedKeys = new Set<string>();
  for (const row of mapping) {
    const field = byKey.get(row.sourceKey);
    if (!field) {
      if (row.required) errors.push(row.sourceLabel || row.sourceKey + " is missing from the form");
      continue;
    }
    const checked = transformValue(field.value, row.transform);
    if (checked.error) errors.push((row.sourceLabel || field.label) + ": " + checked.error);
    const value = checked.value;
    const draftField = draftFieldOf(row);
    if (draftField) {
      mapped[draftField] = value;
      mappedKeys.add(field.key);
    }
    if (!draftField && value) {
      extra.push({ key: field.key, label: row.sourceLabel || field.label, value, type: field.type });
    }
  }
  for (const field of submission.fields) {
    if (mappedKeys.has(field.key) || !field.value) continue;
    if (extra.some((row) => row.key === field.key)) continue;
    extra.push({ key: field.key, label: field.label, value: field.value, type: field.type });
  }
  const regionRaw = mapped.region ?? "";
  const region = normalizeFieldRegion(regionRaw);
  if (region) mapped.region = region;
  const day = normalizeDay(mapped.day ?? "");
  if (day) mapped.day = day;
  return { mapped, extra, regionRaw, region, day, errors };
}

export function missingRequired(mapped: Record<string, string>): string[] {
  const reasons: string[] = [];
  for (const field of DRAFT_FIELDS) {
    if (field === "day" || field === "region" || field === "millName") {
      if (!text(mapped[field])) reasons.push("Missing " + field);
    }
  }
  return reasons;
}

export function buildReviewReasons(input: {
  mapped: Record<string, string>;
  region: string;
  staffId: string;
  matchKind: string;
  extraErrors?: string[];
}): string[] {
  const reasons = [...missingRequired(input.mapped)];
  if (!input.region) reasons.push("Unknown region");
  if (input.region && !input.staffId) reasons.push("No field staff for this region");
  if (input.matchKind === "ambiguous") reasons.push("Customer match is ambiguous");
  for (const error of input.extraErrors ?? []) reasons.push(error);
  return [...new Set(reasons)];
}

/** Requirement / follow-up rules are enforced on intake; drafts with neither
 *  still surface a review reason instead of blocking a historical correction. */
export function rawSnapshot(submission: FieldSubmission): Record<string, unknown> {
  return {
    formId: submission.formId,
    formName: submission.formName,
    externalSubmissionId: submission.externalSubmissionId,
    submittedAt: submission.submittedAt,
    fields: submission.fields.map((field) => ({
      key: field.key, label: field.label, type: field.type, value: field.value,
    })),
  };
}

export function valueForTarget(draft: { mapped: Record<string, string>; extra: ExtraAnswer[]; mapping: FieldMapping[] }, target: string): string {
  const rows = draft.mapping.filter((row) => row.customerTarget === target);
  const values: string[] = [];
  for (const row of rows) {
    if (row.draftField && isDraftField(row.draftField)) {
      const value = text(draft.mapped[row.draftField]);
      if (value) values.push(value);
      continue;
    }
    const value = text(draft.extra.find((extra) => extra.key === row.sourceKey)?.value);
    if (value) values.push(value);
  }
  return values.join(", ");
}
