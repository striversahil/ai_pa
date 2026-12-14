// spec-gates.ts — nested specs + conditional gates (pure, no D1 import).
//
// Storage stays flat: every answer lives in `attrValues[childKey]`. This file
// only decides WHERE a spec shows (parentKey tree) and WHEN it shows / is
// required (gate rules in the existing `KypGuide.condition` JSON array).
//
// Gate shape (alongside the legacy bounds `{whenKey, whenValue, key, min?, max?}`):
//   { key, whenKey, op: 'eq'|'has'|'notempty'|'neq', whenValue?, hide?, require? }
// `hide:true`  = hidden unless at least one hide gate for the key matches.
// `require:true` = required (when visible) if the base list requires it OR any
// require gate matches. A gate whose trigger is itself hidden never matches.
// Hidden values are KEPT in attrValues + the typed index (searchable, no data
// loss) but ignored for `missing` and for blocking errors.
//
// mirror: founder-os_frontend/src/product-line/filters.ts#gateMath
// (guard `kyp-schema` runs both on the same fixture).

export type GateOp = 'eq' | 'has' | 'notempty' | 'neq';

export interface SpecGate {
  key: string;
  whenKey: string;
  op: GateOp;
  whenValue?: string;
  hide?: boolean;
  require?: boolean;
}

export interface GateContract {
  props: Record<string, unknown>;
  required?: string[];
  parents?: Record<string, string>;
  gates?: SpecGate[];
}

const KEY_RE = /^[a-z0-9_]{1,64}$/;

function cleanKey(v: unknown): string | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s || s.length > 64) return null;
  if (!KEY_RE.test(s)) return null;
  return s;
}

/** One gate object or null (bounds-only objects return null here). */
export function parseGate(raw: unknown): SpecGate | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const key = cleanKey(r.key);
  const whenKey = cleanKey(r.whenKey);
  if (!key || !whenKey) return null;
  // A pure bounds rule (min/max, no gate intent) is not a gate.
  const hasGateIntent =
    r.op !== undefined || r.hide !== undefined || r.require !== undefined;
  if (!hasGateIntent) return null;
  const opRaw = String(r.op ?? 'eq').trim().toLowerCase();
  if (opRaw !== 'eq' && opRaw !== 'has' && opRaw !== 'notempty' && opRaw !== 'neq') return null;
  const op = opRaw as GateOp;
  let whenValue: string | undefined;
  if (r.whenValue !== undefined && r.whenValue !== null) {
    whenValue = String(r.whenValue);
    if (op === 'eq' || op === 'has' || op === 'neq') {
      if (!whenValue.trim()) return null;
      whenValue = whenValue.trim();
    }
  } else if (op === 'eq' || op === 'has' || op === 'neq') {
    return null;
  }
  const hide = r.hide === true;
  const require = r.require === true;
  if (!hide && !require) return null;
  return { key, whenKey, op, ...(whenValue !== undefined ? { whenValue } : {}), ...(hide ? { hide: true as const } : {}), ...(require ? { require: true as const } : {}) };
}

/** Every gate in a stored `condition` array (bounds rules are skipped). */
export function parseGates(raw: unknown): SpecGate[] {
  if (!raw) return [];
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const v = JSON.parse(raw);
      if (!Array.isArray(v)) return [];
      list = v;
    } catch {
      return [];
    }
  } else if (typeof raw === 'object') {
    return [];
  } else {
    return [];
  }
  const out: SpecGate[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const g = parseGate(item);
    if (!g) continue;
    const sig = `${g.key}|${g.whenKey}|${g.op}|${g.whenValue ?? ''}|${g.hide ? 'h' : ''}|${g.require ? 'r' : ''}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(g);
    if (out.length >= 50) break;
  }
  return out;
}

function hasValue(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  return true;
}

/** Single gate against already-cleaned spec values. Blank trigger never matches. */
export function gateMatches(gate: SpecGate, specs: Record<string, unknown>): boolean {
  const trigger = (specs as Record<string, unknown>)[gate.whenKey];
  if (!hasValue(trigger)) return false;
  switch (gate.op) {
    case 'notempty':
      return true;
    case 'eq':
      if (Array.isArray(trigger)) return false;
      return String(trigger) === String(gate.whenValue ?? '');
    case 'neq':
      if (Array.isArray(trigger)) return false;
      return String(trigger) !== String(gate.whenValue ?? '');
    case 'has':
      if (Array.isArray(trigger)) return (trigger as unknown[]).map(String).includes(String(gate.whenValue ?? ''));
      return String(trigger) === String(gate.whenValue ?? '');
    default:
      return false;
  }
}

/** parents filtered to keys that exist in props (dangling refs become roots). */
export function cleanParents(raw: unknown, props: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [childRaw, parentRaw] of Object.entries(raw as Record<string, unknown>)) {
    const child = cleanKey(childRaw);
    const parent = cleanKey(parentRaw);
    if (!child || !parent) continue;
    if (!(child in (props ?? {}))) continue;
    if (!(parent in (props ?? {}))) continue;
    if (child === parent) continue;
    out[child] = parent;
  }
  return out;
}

/**
 * Visible spec keys for a values document. Fixed-point over at most
 * keys.length passes so a grandchild of a hidden child hides too, at
 * arbitrary depth. A trigger that is itself hidden never matches.
 */
export function visibleKeys(contract: GateContract | null | undefined, specs: Record<string, unknown>): Set<string> {
  const props = contract?.props ?? {};
  const keys = Object.keys(props);
  const keySet = new Set(keys);
  const parents = cleanParents(contract?.parents, props);
  const gates = Array.isArray(contract?.gates) ? (contract.gates as SpecGate[]) : [];
  const hideByKey = new Map<string, SpecGate[]>();
  for (const g of gates) {
    if (!g || g.hide !== true) continue;
    if (!keySet.has(g.key)) continue;
    const list = hideByKey.get(g.key) ?? [];
    list.push(g);
    hideByKey.set(g.key, list);
  }
  const visible = new Set<string>(keys);
  const maxPasses = Math.max(1, Math.min(keys.length + 1, 120));
  for (let pass = 0; pass < maxPasses; pass++) {
    let changed = false;
    for (const key of keys) {
      if (!visible.has(key)) continue;
      const parent = parents[key];
      if (parent && keySet.has(parent) && !visible.has(parent)) {
        visible.delete(key);
        changed = true;
        continue;
      }
      const hides = hideByKey.get(key);
      if (!hides || !hides.length) continue;
      let matched = false;
      for (const g of hides) {
        // Trigger outside the contract (e.g. envelope extras) counts as visible.
        const triggerVisible = !keySet.has(g.whenKey) || visible.has(g.whenKey);
        if (!triggerVisible) continue;
        if (gateMatches(g, specs)) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        visible.delete(key);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return visible;
}

/**
 * Required spec keys for a values document: base required (when visible) plus
 * any visible key whose require gate matches on a visible trigger.
 * Order follows props insertion (== sortOrder in the live catalogue).
 */
export function requiredKeys(contract: GateContract | null | undefined, specs: Record<string, unknown>): string[] {
  const props = contract?.props ?? {};
  const keys = Object.keys(props);
  const keySet = new Set(keys);
  const visible = visibleKeys(contract, specs);
  const base = new Set((contract?.required ?? []).filter((k) => visible.has(k)));
  const gates = Array.isArray(contract?.gates) ? (contract.gates as SpecGate[]) : [];
  const reqByKey = new Map<string, SpecGate[]>();
  for (const g of gates) {
    if (!g || g.require !== true) continue;
    if (!visible.has(g.key)) continue;
    const list = reqByKey.get(g.key) ?? [];
    list.push(g);
    reqByKey.set(g.key, list);
  }
  const out: string[] = [];
  for (const key of keys) {
    if (!visible.has(key)) continue;
    if (base.has(key)) {
      out.push(key);
      continue;
    }
    const reqs = reqByKey.get(key);
    if (!reqs || !reqs.length) continue;
    for (const g of reqs) {
      // Trigger hidden => gate never matches (same rule as visibility).
      const tv = keySet.has(g.whenKey) ? visible.has(g.whenKey) : true;
      if (!tv) continue;
      if (gateMatches(g, specs)) {
        out.push(key);
        break;
      }
    }
  }
  return out;
}
