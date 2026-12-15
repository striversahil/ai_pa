// modules/ops/conditions.ts — the closed condition schema (§6.7).
//
// PURE and sync-only: no `io`, no D1, no fetch — so a rule can be evaluated
// identically in the dispatcher, in a test and in the console preview.
//
// A condition is a small closed JSON shape canonicalized BEFORE hashing, so the
// `conditionHash` (the coverage identity) is stable across key order,
// whitespace and numeric spelling:
//
//   { "all": [ { "path": "changes.rateStatus", "op": "eq", "value": "rates_received" } ] }
//
// Ops: eq · neq · gt · gte · lt · lte · in · contains · exists · changed.
// Paths address the row: changes.<field>, payload.<field>, domain, source,
// entityType, entityId, eventType, actorId.
//
// The hash is an IDENTITY key, not a security digest: a 64-bit FNV-1a over the
// canonical JSON. It must be sync (crypto.subtle is async) and identical in the
// Worker and in Node tests, which a pure implementation guarantees.

export type CondOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'contains' | 'exists' | 'changed';

export const COND_OPS: readonly CondOp[] = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'contains', 'exists', 'changed'];

export interface Predicate {
  path: string;
  op: CondOp;
  value?: unknown;
}

export interface Condition {
  /** Every predicate must hold. */
  all?: Predicate[];
  /** At least one predicate must hold. */
  any?: Predicate[];
}

/** The row a condition is evaluated against (README: payload aliases changes
 *  until Phase 7 adds a distinct ingested payload column). */
export interface EvalRow {
  /** The core_log row id — provenance for the task/notification it produces. */
  id?: string;
  eventType?: string;
  domain?: string;
  source?: string;
  entityType?: string;
  entityId?: string;
  actorId?: string;
  changes?: Record<string, unknown>;
  payload?: Record<string, unknown>;
}

// ── Canonicalization + identity ─────────────────────────────────────────────

function fnv1a(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function hex32(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}

/** Stable 64-bit identity hash of an arbitrary string (two seeded passes). */
export function stableHash(s: string): string {
  return hex32(fnv1a(String(s))) + hex32(fnv1a(String(s), 0x9e3779b9));
}

function normalizeValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(normalizeValue).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const raw = v.trim();
    // A numeric-looking string canonicalizes to a NUMBER so '142.50' and 142.5
    // are the same condition. Comparisons are loose (see looseEq), so this never
    // changes what a rule matches — only its identity.
    if (raw !== '' && Number.isFinite(Number(raw))) return Number(raw);
    return raw;
  }
  return v ?? null;
}

function predicateKey(p: Predicate): string {
  return `${p.path}|${p.op}|${JSON.stringify(p.value ?? null)}`;
}

function normalizePredicate(p: unknown): Predicate | null {
  if (!p || typeof p !== 'object') return null;
  const raw = p as Record<string, unknown>;
  const path = String(raw.path ?? '').trim();
  const op = String(raw.op ?? '').trim() as CondOp;
  if (!path || !COND_OPS.includes(op)) return null;
  const out: Predicate = { path, op };
  if (raw.value !== undefined) out.value = normalizeValue(raw.value);
  return out;
}

function normalizeList(list: unknown): Predicate[] {
  const rows = (Array.isArray(list) ? list : []).map(normalizePredicate).filter((p): p is Predicate => !!p);
  return rows.sort((a, b) => predicateKey(a).localeCompare(predicateKey(b)));
}

/** Sort keys, normalize values, sort `all[]`/`any[]`, drop empty groups. */
export function canonicalCondition(cond: Condition | null | undefined): Condition {
  const out: Condition = {};
  const all = normalizeList(cond?.all);
  const any = normalizeList(cond?.any);
  if (all.length) out.all = all;
  if (any.length) out.any = any;
  return out;
}

/** True when the condition is the empty (whole-eventType) condition. */
export function isWholeType(cond: Condition | null | undefined): boolean {
  const c = canonicalCondition(cond);
  return !c.all?.length && !c.any?.length;
}

/** The coverage identity: canonical hash of the condition ('' = whole type). */
export function conditionHash(cond: Condition | null | undefined): string {
  if (isWholeType(cond)) return '';
  return stableHash(JSON.stringify(canonicalCondition(cond)));
}

/** Reject unknown operators / missing paths BEFORE a rule is stored (§6.7 is closed). */
export function validateCondition(cond: Condition | null | undefined): string | null {
  if (cond == null) return null;
  const check = (list: unknown, label: string): string | null => {
    if (list === undefined) return null;
    if (!Array.isArray(list)) return `condition.${label} must be an array`;
    for (const p of list) {
      if (!p || typeof p !== 'object') return `condition.${label} entry must be an object`;
      const raw = p as Record<string, unknown>;
      const path = String(raw.path ?? '').trim();
      const op = String(raw.op ?? '').trim();
      if (!path) return `condition.${label} entry is missing a path`;
      if (!COND_OPS.includes(op as CondOp)) return `unknown operator '${op}' (allowed: ${COND_OPS.join(', ')})`;
      if (op === 'changed' && !/^(changes|payload)\./.test(path)) return "the 'changed' operator needs a changes.<field> path";
      if (op === 'in' && !Array.isArray(raw.value)) return "the 'in' operator needs an array value";
      if (op === 'exists' && 'value' in raw && raw.value !== undefined) return "the 'exists' operator takes no value";
    }
    return null;
  };
  return check(cond.all, 'all') ?? check(cond.any, 'any');
}

// ── Path access ─────────────────────────────────────────────────────────────

const SCALAR_ROOTS = ['domain', 'source', 'entityType', 'entityId', 'eventType', 'actorId'] as const;

function scalar(v: unknown): { found: boolean; value: unknown } {
  const s = v == null ? '' : v;
  return { found: s !== '' && s !== null && s !== undefined, value: s };
}

/** Resolve one path against the row. `found` distinguishes "absent" from "null". */
export function readPath(row: EvalRow, path: string): { found: boolean; value: unknown } {
  const parts = String(path ?? '').split('.').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { found: false, value: undefined };
  const [root, ...rest] = parts;
  if ((SCALAR_ROOTS as readonly string[]).includes(root)) return scalar((row as any)[root]);
  const base = root === 'payload' ? row.payload ?? row.changes : root === 'changes' ? row.changes : undefined;
  if (base === undefined) return { found: false, value: undefined };
  let cur: unknown = base;
  for (const seg of rest) {
    if (cur && typeof cur === 'object' && Object.prototype.hasOwnProperty.call(cur, seg)) {
      cur = (cur as Record<string, unknown>)[seg];
    } else {
      return { found: false, value: undefined };
    }
  }
  return { found: true, value: cur };
}

function asNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** Loose equality: numbers compare numerically, everything else as strings. */
export function looseEq(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const na = asNum(a);
  const nb = asNum(b);
  if (na !== null && nb !== null) return na === nb;
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

function changedIn(row: EvalRow, path: string): boolean {
  const parts = path.split('.');
  const root = parts[0];
  const obj = root === 'payload' ? row.payload ?? row.changes : row.changes;
  const field = parts.slice(1).join('.');
  return !!obj && !!field && Object.prototype.hasOwnProperty.call(obj, field);
}

/** Evaluate one predicate. Unknown ops never match (they cannot be stored). */
export function evaluatePredicate(p: Predicate, row: EvalRow): boolean {
  if (p.op === 'changed') return changedIn(row, p.path);
  const { found, value } = readPath(row, p.path);
  switch (p.op) {
    case 'exists':
      return found && value !== null && value !== undefined && String(value) !== '';
    case 'eq':
      return looseEq(value, p.value);
    case 'neq':
      return !looseEq(value, p.value);
    case 'in':
      return Array.isArray(p.value) && (p.value as unknown[]).some((x) => looseEq(value, x));
    case 'contains':
      if (Array.isArray(value)) return value.some((x) => looseEq(x, p.value));
      return String(value ?? '').toLowerCase().includes(String(p.value ?? '').toLowerCase());
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const a = asNum(value);
      const b = asNum(p.value);
      if (a === null || b === null) {
        const sa = String(value ?? '');
        const sb = String(p.value ?? '');
        if (p.op === 'gt') return sa > sb;
        if (p.op === 'gte') return sa >= sb;
        if (p.op === 'lt') return sa < sb;
        return sa <= sb;
      }
      if (p.op === 'gt') return a > b;
      if (p.op === 'gte') return a >= b;
      if (p.op === 'lt') return a < b;
      return a <= b;
    }
    default:
      return false;
  }
}

/** `all[]` AND `any[]`; an empty condition matches every row of the eventType. */
export function evaluateCondition(cond: Condition | null | undefined, row: EvalRow): boolean {
  const all = Array.isArray(cond?.all) ? cond.all : [];
  const any = Array.isArray(cond?.any) ? cond.any : [];
  if (!all.length && !any.length) return true;
  if (all.length && !all.every((p) => evaluatePredicate(p, row))) return false;
  if (any.length && !any.some((p) => evaluatePredicate(p, row))) return false;
  return true;
}

/** Human sentence for the console / the "why did this match" trace (§6.3). */
export function describeCondition(cond: Condition | null | undefined): string {
  const c = canonicalCondition(cond);
  const one = (p: Predicate): string => {
    if (p.op === 'changed') return `${p.path} changed`;
    if (p.op === 'exists') return `${p.path} exists`;
    if (p.op === 'in') return `${p.path} in [${(Array.isArray(p.value) ? p.value : []).map((v) => String(v)).join(', ')}]`;
    return `${p.path} ${p.op} ${Array.isArray(p.value) ? JSON.stringify(p.value) : String(p.value ?? '')}`;
  };
  const parts: string[] = [];
  if (c.all?.length) parts.push(c.all.map(one).join(' AND '));
  if (c.any?.length) parts.push(c.any.map(one).join(' OR '));
  return parts.length ? parts.join(' · ') : 'any row of this event type';
}
