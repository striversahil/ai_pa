// spec-conditions.ts — conditional field state, shared by every surface.
//
// One home for the rule math on the frontend: the missing-field mirror, the
// dashboard rule builder, the quote drawer and stock all ask the same two
// questions ("is this field in play?" and "is it required?"). Nothing is ever
// hidden — only active/inactive — so no surface can show a different field set.
// Operators are per trigger type: numbers compare (gt/gte/lt/lte/between) or
// take value lists (in/notin of 8, 100), text matches substrings
// (contains / startswith), and `array` is the multi-pick "choice" type
// (has / hasany match any selected option), plus "is answered" / "is not
// answered" (notempty / empty) for any trigger type.
// mirror: founder-os_backend/src/automations/product-line/spec-conditions.ts
// (guard `kyp-schema` runs both on the same fixture).
import type { ConditionEffect, ConditionOp, SpecCondition } from "./types";

export interface ConditionContract {
  props: Record<string, unknown>;
  required?: string[];
  conditions?: SpecCondition[];
}

export const MAX_CONDITIONS_PER_SPEC = 10;

const LIST_OPS = ["in", "notin", "hasany"] as const;
const NUM_OPS = ["gt", "gte", "lt", "lte"] as const;
const ALL_OPS = [
  "eq", "neq", "in", "notin",
  "gt", "gte", "lt", "lte", "between",
  "contains", "startswith",
  "has", "hasany", "notempty", "empty",
];

/** Finite number out of a stored value, else null (never NaN). */
function numOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return null;
}

function hasValue(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/** Parse rule objects out of a `condition` column (array, single object, or JSON text). */
export function parseConditions(raw: unknown, fallbackKey?: string): SpecCondition[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === "object") list = [raw];
  else if (typeof raw === "string" && raw.trim()) {
    try {
      const v = JSON.parse(raw);
      if (Array.isArray(v)) list = v;
      else if (v && typeof v === "object") list = [v];
      else return [];
    } catch {
      return [];
    }
  }
  const out: SpecCondition[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const effect = String(r.effect ?? "").trim().toLowerCase() as ConditionEffect;
    if (!["required", "optional", "active", "inactive"].includes(effect)) continue;
    const key = String(r.key ?? fallbackKey ?? "").trim();
    const whenKey = String(r.whenKey ?? "").trim();
    if (!key || !whenKey || key === whenKey) continue;
    const op = String(r.op ?? "eq").trim().toLowerCase() as ConditionOp;
    if (!ALL_OPS.includes(op)) continue;
    const values = (Array.isArray(r.whenValues) ? r.whenValues : [])
      .map((x) => String(x ?? "").trim())
      .filter(Boolean);
    if (op === "notempty" || op === "empty") {
      out.push({ key, whenKey, op, effect });
      continue;
    }
    if ((LIST_OPS as readonly string[]).includes(op)) {
      const list = values.length ? values : String(r.whenValue ?? "").trim() ? [String(r.whenValue).trim()] : [];
      if (!list.length) continue;
      out.push({ key, whenKey, op, whenValues: list, effect });
      continue;
    }
    if (op === "between") {
      if (values.length < 2 || numOf(values[0]) === null || numOf(values[1]) === null) continue;
      out.push({ key, whenKey, op, whenValues: [values[0], values[1]], effect });
      continue;
    }
    const value = String(r.whenValue ?? "").trim();
    if (!value) continue;
    if ((NUM_OPS as readonly string[]).includes(op) && numOf(value) === null) continue;
    out.push({ key, whenKey, op, whenValue: value, effect });
  }
  return out;
}

/** The rules that govern one field, in the order they were written. */
export function conditionsFor(condition: unknown, key: string): SpecCondition[] {
  return parseConditions(condition, key).filter((c) => c.key === key);
}

/** True when a draft rule carries everything the server needs to store it.
 *  Used by the builder so a partial edit never PATCHes a rule the backend
 *  would reject (mirror: backend `parseCondition`). */
export function conditionRuleComplete(raw: unknown, key?: string): boolean {
  return parseConditions([raw], key).length === 1;
}

/** Does one rule's trigger match the answers so far? */
export function conditionMatches(c: SpecCondition, specs: Record<string, unknown>): boolean {
  const v = specs[c.whenKey];
  switch (c.op) {
    case "notempty":
      return hasValue(v);
    case "empty":
      return !hasValue(v);
    case "eq":
      return !Array.isArray(v) && hasValue(v) && String(v) === String(c.whenValue ?? "");
    case "neq":
      return !Array.isArray(v) && hasValue(v) && String(v) !== String(c.whenValue ?? "");
    case "in":
      return !Array.isArray(v) && hasValue(v) && (c.whenValues ?? []).includes(String(v));
    case "notin": {
      // A blank answer counts as "not one of", so a rule can make a field
      // inactive until the trigger reaches one of the listed values.
      const list = c.whenValues ?? [];
      if (Array.isArray(v)) return !v.some((x) => list.includes(String(x)));
      if (!hasValue(v)) return true;
      return !list.includes(String(v));
    }
    case "has":
      if (Array.isArray(v)) return v.map(String).includes(String(c.whenValue ?? ""));
      return hasValue(v) && String(v) === String(c.whenValue ?? "");
    case "hasany": {
      const list = c.whenValues ?? [];
      if (Array.isArray(v)) return v.some((x) => list.includes(String(x)));
      return hasValue(v) && list.includes(String(v));
    }
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const n = numOf(v);
      const w = numOf(c.whenValue);
      if (n === null || w === null) return false;
      if (c.op === "gt") return n > w;
      if (c.op === "gte") return n >= w;
      if (c.op === "lt") return n < w;
      return n <= w;
    }
    case "between": {
      const n = numOf(v);
      const lo = numOf((c.whenValues ?? [])[0]);
      const hi = numOf((c.whenValues ?? [])[1]);
      if (n === null || lo === null || hi === null) return false;
      return n >= Math.min(lo, hi) && n <= Math.max(lo, hi);
    }
    case "contains":
    case "startswith": {
      if (Array.isArray(v) || !hasValue(v)) return false;
      const hay = String(v).toLowerCase();
      const needle = String(c.whenValue ?? "").toLowerCase();
      if (!needle) return false;
      return c.op === "contains" ? hay.includes(needle) : hay.startsWith(needle);
    }
    default:
      return false;
  }
}

export interface FieldState {
  active: boolean;
  required: boolean;
}

/** Active / required state of one field. Inactive always beats required. */
export function fieldState(
  conditions: SpecCondition[] | undefined,
  key: string,
  specs: Record<string, unknown>,
  baseRequired = false,
): FieldState {
  let active = true;
  let required: boolean | null = null;
  for (const c of conditions ?? []) {
    if (c.key !== key || !conditionMatches(c, specs)) continue;
    if (c.effect === "inactive") active = false;
    else if (c.effect === "active") active = true;
    else if (c.effect === "required") required = true;
    else if (c.effect === "optional") required = false;
  }
  if (!active) return { active: false, required: false };
  return { active: true, required: required ?? baseRequired };
}

/** Keys that are active + required right now, in catalogue order. */
export function requiredKeys(contract: ConditionContract, specs: Record<string, unknown>): string[] {
  const base = new Set(contract.required ?? []);
  const out: string[] = [];
  for (const key of Object.keys(contract.props ?? {})) {
    const st = fieldState(contract.conditions, key, specs, base.has(key));
    if (st.active && st.required) out.push(key);
  }
  return out;
}

/** Keys that are editable right now (everything else renders greyed). */
export function activeKeys(contract: ConditionContract, specs: Record<string, unknown>): Set<string> {
  const base = new Set(contract.required ?? []);
  const out = new Set<string>();
  for (const key of Object.keys(contract.props ?? {})) {
    if (fieldState(contract.conditions, key, specs, base.has(key)).active) out.add(key);
  }
  return out;
}