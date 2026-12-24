// spec-conditions.ts — conditional field state for the KYP spec contract.
//
// Founder decision 2026-12-15: a selected value in one spec decides whether
// ANOTHER spec is required, optional, active or inactive. Nothing is ever
// hidden, so the dashboard, the vendor-rate drawer and stock always render the
// same fields — only editability and requiredness change. (The earlier
// parent/child "nesting" idea was removed; storage was always flat:
// `attrValues[attrKey]`.)
//
// Rules live in `KypGuide.condition` next to the numeric bounds rules:
//   { whenKey, op, whenValue? | whenValues?, effect }
//   op:     eq | neq | in | notin | gt | gte | lt | lte | between |
//           contains | startswith | has | hasany | notempty | empty
//   effect: required | optional | active | inactive
//
// The operator set is per trigger TYPE (the editor only offers the sensible
// ones): numbers compare (gt/gte/lt/lte/between) and take value lists (in/notin
// of 8, 100); text matches substrings (contains / startswith); `array` is the
// multi-pick "choice" type and matches on any selected option (has / hasany);
// every type also has "is answered" / "is not answered" (notempty / empty).
//
// Precedence: rules for a field are applied IN ORDER; the last matching rule
// wins for the dimension it sets. Inactive always wins over required.
// An inactive field keeps its stored value but is never required, never
// counted as missing, and never blocks a save.
//
// mirror: founder-os_frontend/src/product-line/spec-conditions.ts
// (guard `kyp-schema` runs both on the same fixture).

export type ConditionOp =
  | 'eq' | 'neq' | 'in' | 'notin'
  | 'gt' | 'gte' | 'lt' | 'lte' | 'between'
  | 'contains' | 'startswith'
  | 'has' | 'hasany' | 'notempty' | 'empty';
export type ConditionEffect = 'required' | 'optional' | 'active' | 'inactive';

export const CONDITION_OPS: ConditionOp[] = [
  'eq', 'neq', 'in', 'notin',
  'gt', 'gte', 'lt', 'lte', 'between',
  'contains', 'startswith',
  'has', 'hasany', 'notempty', 'empty',
];
/** Ops that carry a LIST of values. */
const LIST_OPS: ConditionOp[] = ['in', 'notin', 'hasany'];
/** Ops that carry one number. */
const NUM_OPS: ConditionOp[] = ['gt', 'gte', 'lt', 'lte'];
/** Ops that carry a free-text fragment. */
const TEXT_OPS: ConditionOp[] = ['contains', 'startswith'];
export const CONDITION_EFFECTS: ConditionEffect[] = ['required', 'optional', 'active', 'inactive'];

export interface SpecCondition {
  /** The field whose state this rule changes. */
  key: string;
  /** The spec whose answer is inspected. */
  whenKey: string;
  op: ConditionOp;
  whenValue?: string;
  whenValues?: string[];
  effect: ConditionEffect;
}

export const MAX_CONDITIONS_PER_SPEC = 10;
export const MAX_CONDITION_CHARS = 4000;

export interface ConditionContract {
  props: Record<string, unknown>;
  required?: string[];
  conditions?: SpecCondition[];
}

export interface FieldState {
  active: boolean;
  required: boolean;
}

const KEY_RE = /^[a-z0-9_]{1,64}$/;
const cleanKey = (v: unknown): string | null => {
  const s = String(v ?? '').trim().toLowerCase();
  return s && s.length <= 64 && KEY_RE.test(s) ? s : null;
};
const cleanValues = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
    .slice(0, 40);

/** Finite number out of a stored value, else null (never NaN). */
const numOf = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return null;
};

const hasValue = (v: unknown): boolean => {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'number') return Number.isFinite(v);
  return true;
};

/** One stored rule object → SpecCondition (bounds rules and junk return null). */
export function parseCondition(raw: unknown, fallbackKey?: string): SpecCondition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const effect = String(r.effect ?? '').trim().toLowerCase() as ConditionEffect;
  if (!CONDITION_EFFECTS.includes(effect)) return null;
  const key = cleanKey(r.key ?? fallbackKey);
  const whenKey = cleanKey(r.whenKey);
  if (!key || !whenKey || key === whenKey) return null;
  const opRaw = String(r.op ?? 'eq').trim().toLowerCase() as ConditionOp;
  if (!CONDITION_OPS.includes(opRaw)) return null;
  const op = opRaw;
  if (op === 'notempty' || op === 'empty') return { key, whenKey, op, effect };
  if (LIST_OPS.includes(op)) {
    const list = cleanValues(r.whenValues ?? (r.whenValue !== undefined ? [r.whenValue] : []));
    if (!list.length) return null;
    return { key, whenKey, op, whenValues: list, effect };
  }
  if (op === 'between') {
    const list = cleanValues(r.whenValues ?? []);
    if (list.length < 2 || numOf(list[0]) === null || numOf(list[1]) === null) return null;
    return { key, whenKey, op, whenValues: [list[0], list[1]], effect };
  }
  const value = r.whenValue !== undefined && r.whenValue !== null ? String(r.whenValue).trim() : '';
  if (!value) return null;
  if (NUM_OPS.includes(op)) {
    if (numOf(value) === null) return null;
    return { key, whenKey, op, whenValue: value, effect };
  }
  return { key, whenKey, op, whenValue: value, effect };
}

/** Every rule in a stored `condition` column (array, single object or JSON text). */
export function parseConditions(raw: unknown, fallbackKey?: string): SpecCondition[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === 'object') list = [raw];
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const v = JSON.parse(raw);
      if (Array.isArray(v)) list = v;
      else if (v && typeof v === 'object') list = [v];
      else return [];
    } catch {
      return [];
    }
  } else return [];
  const out: SpecCondition[] = [];
  for (const item of list) {
    const c = parseCondition(item, fallbackKey);
    if (!c) continue;
    out.push(c);
    if (out.length >= 200) break;
  }
  return out;
}

/** Does one rule's trigger match the answers so far? */
export function conditionMatches(c: SpecCondition, specs: Record<string, unknown>): boolean {
  const v = specs?.[c.whenKey];
  switch (c.op) {
    case 'notempty':
      return hasValue(v);
    case 'empty':
      return !hasValue(v);
    case 'eq':
      return !Array.isArray(v) && hasValue(v) && String(v) === String(c.whenValue ?? '');
    case 'neq':
      return !Array.isArray(v) && hasValue(v) && String(v) !== String(c.whenValue ?? '');
    case 'in':
      return !Array.isArray(v) && hasValue(v) && (c.whenValues ?? []).includes(String(v));
    case 'notin': {
      // A blank answer is "not one of" — this is how a field starts inactive
      // until the trigger reaches one of the listed values.
      const list = c.whenValues ?? [];
      if (Array.isArray(v)) return !v.some((x) => list.includes(String(x)));
      if (!hasValue(v)) return true;
      return !list.includes(String(v));
    }
    case 'has':
      if (Array.isArray(v)) return v.map(String).includes(String(c.whenValue ?? ''));
      return hasValue(v) && String(v) === String(c.whenValue ?? '');
    case 'hasany': {
      const list = c.whenValues ?? [];
      if (Array.isArray(v)) return v.some((x) => list.includes(String(x)));
      return hasValue(v) && list.includes(String(v));
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const n = numOf(v);
      const w = numOf(c.whenValue);
      if (n === null || w === null) return false;
      if (c.op === 'gt') return n > w;
      if (c.op === 'gte') return n >= w;
      if (c.op === 'lt') return n < w;
      return n <= w;
    }
    case 'between': {
      const n = numOf(v);
      const lo = numOf((c.whenValues ?? [])[0]);
      const hi = numOf((c.whenValues ?? [])[1]);
      if (n === null || lo === null || hi === null) return false;
      return n >= Math.min(lo, hi) && n <= Math.max(lo, hi);
    }
    case 'contains':
    case 'startswith': {
      if (Array.isArray(v) || !hasValue(v)) return false;
      const hay = String(v).toLowerCase();
      const needle = String(c.whenValue ?? '').toLowerCase();
      if (!needle) return false;
      return c.op === 'contains' ? hay.includes(needle) : hay.startsWith(needle);
    }
    default:
      return false;
  }
}

/**
 * Active / required state of ONE spec for a given answer document.
 * `baseRequired` is the spec's own `isRequired` checkbox.
 */
export function fieldState(
  conditions: SpecCondition[] | undefined,
  key: string,
  specs: Record<string, unknown>,
  baseRequired = false,
): FieldState {
  let active = true;
  let required: boolean | null = null;
  for (const c of conditions ?? []) {
    if (!c || c.key !== key) continue;
    if (!conditionMatches(c, specs)) continue;
    if (c.effect === 'inactive') active = false;
    else if (c.effect === 'active') active = true;
    else if (c.effect === 'required') required = true;
    else if (c.effect === 'optional') required = false;
  }
  // Inactive is terminal: a field that is not in play cannot be mandatory.
  if (!active) return { active: false, required: false };
  return { active: true, required: required ?? baseRequired };
}

/** Every spec key whose state is `active` + `required`, in catalogue order. */
export function requiredKeys(contract: ConditionContract | null | undefined, specs: Record<string, unknown>): string[] {
  const props = contract?.props ?? {};
  const base = new Set(contract?.required ?? []);
  const conditions = contract?.conditions ?? [];
  const out: string[] = [];
  for (const key of Object.keys(props)) {
    const st = fieldState(conditions, key, specs, base.has(key));
    if (st.active && st.required) out.push(key);
  }
  return out;
}

/** Keys that are active (editable) right now — everything else is inactive. */
export function activeKeys(contract: ConditionContract | null | undefined, specs: Record<string, unknown>): Set<string> {
  const props = contract?.props ?? {};
  const base = new Set(contract?.required ?? []);
  const conditions = contract?.conditions ?? [];
  const out = new Set<string>();
  for (const key of Object.keys(props)) {
    if (fieldState(conditions, key, specs, base.has(key)).active) out.add(key);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Write-side validation (pure). `catalog-write.ts` loads the product's specs.
// ─────────────────────────────────────────────────────────────────────────────

export interface SpecContext {
  keys: Set<string>;
}

/** Rules from a body, dropping bad ops, unknown specs and self-references. */
export function sanitizeConditions(raw: unknown, ctx: SpecContext): SpecCondition[] {
  const out: SpecCondition[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const c = parseCondition(item);
    if (!c) continue;
    if (!ctx.keys.has(c.key) || !ctx.keys.has(c.whenKey)) continue;
    if (c.key === c.whenKey) continue;
    out.push(c);
    if (out.length >= MAX_CONDITIONS_PER_SPEC) break;
  }
  return out;
}

function conditionList(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) return raw as Record<string, unknown>[];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Numeric if/then bounds inside a stored `condition` array (never dropped). */
export function boundsRulesOf(raw: unknown): Record<string, unknown>[] {
  return conditionList(raw).filter((r) => {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
    if (!String(r.key ?? '').trim() || !String(r.whenKey ?? '').trim()) return false;
    if (r.effect !== undefined) return false;
    return typeof r.min === 'number' || typeof r.max === 'number';
  });
}

/**
 * The `condition` column for a rule edit: stored numeric bounds are preserved
 * and the validated field rules appended.
 * `undefined` = the request touched neither `conditions` nor `condition`.
 *
 * An explicit `[]` clears every field rule (bounds are still kept). A
 * non-empty list with an incomplete/unknown rule is a 400 instead of silently
 * dropping it (a partial UI draft must never erase the stored condition).
 */
export function conditionsFor(body: any, ctx: SpecContext, currentRaw: unknown): string | null | undefined {
  if (body?.conditions === undefined && body?.condition === undefined) return undefined;
  if (body?.conditions === undefined) {
    // Direct `condition` write (bounds API / older callers): unchanged.
    return body.condition === null ? null : JSON.stringify(body.condition).slice(0, 2000);
  }
  if (!Array.isArray(body.conditions)) {
    throw Object.assign(new Error('conditions must be an array'), { status: 400 });
  }
  const raw = body.conditions;
  if (raw.length > MAX_CONDITIONS_PER_SPEC) {
    throw Object.assign(new Error(`at most ${MAX_CONDITIONS_PER_SPEC} conditions per spec`), { status: 400 });
  }
  const cleaned = sanitizeConditions(raw, ctx);
  if (cleaned.length !== raw.length) {
    const bad = raw.find((item: unknown) => sanitizeConditions([item], ctx).length === 0);
    const parsed = parseCondition(bad);
    const reason = !parsed
      ? 'is incomplete or invalid (fill in the value / list)'
      : !ctx.keys.has(parsed.key) || !ctx.keys.has(parsed.whenKey)
        ? 'references an unknown spec'
        : 'references itself';
    throw Object.assign(new Error(`condition rule ${reason}`), { status: 400 });
  }
  const all = [...boundsRulesOf(currentRaw), ...cleaned];
  return all.length ? JSON.stringify(all).slice(0, MAX_CONDITION_CHARS) : null;
}