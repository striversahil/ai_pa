// Safe expression resolution shared by persistent runs, publication checks,
// simulation and the editor preview. Values are read-only data paths and a
// bounded formatting pipeline; expressions are never evaluated as code.
import { requireInput as check } from '../ap-flow/messaging/pure';
import { kolkataDayString } from '../../shared/ist-time';
import type { Data } from './registry';
import { parseExpression, variablePaths, type ExpressionVariable } from './expression-codec';
import { applyCall, readField } from './expression-call';
import { acceptsBlank, isCallText, isMethodName } from './expression-methods';
import { SECRET_MASK, isSecretPath } from './preview-mask';

// Legacy input.*, output.* and ai.* variables are stored as flat keys.
export function getPath(data: Data, path: string): any {
  const key = String(path || '').replace(/^\$json\./, '').replace(/\[(\d+)\]/g, '.$1');
  if (data && Object.hasOwn(data, key)) return data[key];
  let cur: any = data;
  for (const part of key.split('.')) {
    if (!cur || typeof cur !== 'object' || !Object.hasOwn(cur, part)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function asArray(value: unknown, label: string): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { const v = JSON.parse(value); if (Array.isArray(v)) return v; } catch { /* not JSON */ }
  }
  check(false, `${label} expects an array`);
}

function truthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'string') return !['', '0', 'false', 'no', 'null', 'undefined'].includes(value.trim().toLowerCase());
  return !!value;
}

function num(value: unknown): number {
  const n = Number(value); check(Number.isFinite(n), 'Expected a number'); return n;
}

function dateValue(value: unknown): Date {
  const at = new Date(typeof value === 'number' ? value : String(value));
  check(Number.isFinite(at.getTime()), 'Expected a date'); return at;
}

function fieldOf(row: unknown, path: string): unknown {
  return path ? getPath(row as Data, path) : row;
}

export function format(value: unknown, operation: string): any {
  if (operation.startsWith('default:') || operation.startsWith('coalesce:')) return value;
  if (operation === 'trim') return String(value).trim();
  if (operation === 'upper') return String(value).toUpperCase();
  if (operation === 'lower') return String(value).toLowerCase();
  if (operation === 'capitalize') { const t = String(value); return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : ''; }
  if (operation === 'length' || operation === 'count') {
    check(typeof value === 'string' || Array.isArray(value), 'Expected text or an array');
    return value.length;
  }
  if (operation === 'json') return JSON.stringify(value);
  if (operation === 'first' || operation === 'last') {
    const list = asArray(value, operation);
    return list.length ? list[operation === 'first' ? 0 : list.length - 1] : null;
  }
  if (operation === 'unique') {
    const list = asArray(value, 'unique');
    const seen = new Set<string>();
    return list.filter((row) => { const key = JSON.stringify(row); if (seen.has(key)) return false; seen.add(key); return true; });
  }
  if (operation === 'sort' || operation === 'reverse') {
    const list = [...asArray(value, operation)];
    if (operation === 'reverse') return list.reverse();
    return list.sort((a, b) => String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true }));
  }
  if (operation.startsWith('pluck:')) {
    const field = operation.slice(6); check(field, 'Name a field to pluck');
    return asArray(value, 'pluck').map((row) => fieldOf(row, field));
  }
  if (operation.startsWith('where:')) {
    const [field, ...rest] = operation.slice(6).split('='); const want = rest.join('=').toLowerCase();
    check(field && rest.length, 'Use where:field=value');
    return asArray(value, 'where').filter((row) => String(fieldOf(row, field) ?? '').trim().toLowerCase() === want);
  }
  if (operation.startsWith('sum:') || operation.startsWith('avg:') || operation.startsWith('min:') || operation.startsWith('max:')) {
    const [fn, field] = operation.split(':'); const list = asArray(value, fn);
    check(list.length, 'Cannot aggregate an empty array');
    const nums = list.map((row) => { const n = Number(fieldOf(row, field)); check(Number.isFinite(n), 'Expected numeric items'); return n; });
    if (fn === 'sum') return nums.reduce((a, b) => a + b, 0);
    if (fn === 'avg') return nums.reduce((a, b) => a + b, 0) / nums.length;
    if (fn === 'min') return Math.min(...nums);
    return Math.max(...nums);
  }
  if (operation.startsWith('join:')) {
    const [, sep, ...fieldParts] = operation.split(':');
    const field = fieldParts.join(':'); const list = asArray(value, 'join');
    return list.map((row) => String(field ? fieldOf(row, field) ?? '' : row ?? '')).join(sep);
  }
  if (operation.startsWith('contains:') || operation.startsWith('startsWith:') || operation.startsWith('endsWith:') || operation.startsWith('equals:') || operation.startsWith('notEquals:')) {
    const [name, ...rest] = operation.split(':'); const needle = rest.join(':');
    const text = Array.isArray(value) ? value.join(',') : String(value ?? '');
    if (name === 'contains') return text.toLowerCase().includes(needle.toLowerCase());
    if (name === 'startsWith') return text.toLowerCase().startsWith(needle.toLowerCase());
    if (name === 'endsWith') return text.toLowerCase().endsWith(needle.toLowerCase());
    if (name === 'equals') return text.toLowerCase() === needle.toLowerCase();
    return text.toLowerCase() !== needle.toLowerCase();
  }
  if (operation.startsWith('replace:')) {
    const rest = operation.slice(8), at = rest.indexOf(':');
    check(at >= 0, 'Use replace:old:new');
    return String(value ?? '').split(rest.slice(0, at)).join(rest.slice(at + 1));
  }
  if (operation.startsWith('truncate:')) {
    const max = Number(operation.slice(9)); check(Number.isInteger(max) && max > 0 && max <= 50000, 'Invalid truncate length');
    const text = String(value ?? ''); return text.length > max ? text.slice(0, max) + '…' : text;
  }
  if (operation === 'boolean') {
    if (typeof value === 'boolean') return value;
    check(/^(true|false|1|0|yes|no)$/i.test(String(value)), 'Expected true or false');
    return /^(true|1|yes)$/i.test(String(value));
  }
  if (operation.startsWith('if:')) {
    const [, yes = '', no = ''] = operation.match(/^if:([^:]*):([\s\S]*)$/) || [];
    check(yes !== undefined && no !== undefined, 'Use if:yes:no');
    return truthy(value) ? yes : no;
  }
  const delta = /^(days|hours|minutes|weekdays|months):(-?\d+)$/.exec(operation);
  if (delta || operation.startsWith('daysUntil:') || operation.startsWith('daysBetween:') || operation.startsWith('hoursBetween:')) {
    const at = dateValue(value);
    if (!delta) {
      const [name, ...rest] = operation.split(':'); const end = dateValue(rest.join(':'));
      const diff = end.getTime() - at.getTime();
      return name === 'hoursBetween' ? diff / 3600000 : diff / 86400000;
    }
    const count = Number(delta[2]);
    check(Math.abs(count) <= (delta[1] === 'minutes' ? 525600 : delta[1] === 'hours' ? 8760 : 3660), 'Date offset too large');
    if (delta[1] === 'minutes') return new Date(at.getTime() + count * 60000).toISOString();
    if (delta[1] === 'hours') return new Date(at.getTime() + count * 3600000).toISOString();
    if (delta[1] === 'days') return new Date(at.getTime() + count * 86400000).toISOString();
    if (delta[1] === 'months') { const next = new Date(at.getTime()); next.setUTCMonth(next.getUTCMonth() + count); return next.toISOString(); }
    for (let left = Math.abs(count); left;) {
      at.setUTCDate(at.getUTCDate() + Math.sign(count));
      if (![0, 6].includes(new Date(kolkataDayString(at)).getUTCDay())) left--;
    }
    return at.toISOString();
  }
  if (operation === 'date') return kolkataDayString(dateValue(value));
  if (operation === 'weekday') return new Date(kolkataDayString(dateValue(value))).getUTCDay();
  if (operation === 'round' || operation === 'floor' || operation === 'ceil') {
    const n = num(value); return operation === 'round' ? Math.round(n) : operation === 'floor' ? Math.floor(n) : Math.ceil(n);
  }
  if (operation === 'number' || operation === 'numeric') {
    const n = num(value); return operation === 'numeric' ? n : n.toLocaleString('en-IN');
  }
  const operand = /^(add|subtract|multiply|divide|modulo):\s*(-?\d+(?:\.\d+)?)$/.exec(operation);
  if (operand) {
    const n = num(value), v = Number(operand[2]);
    check(operand[1] !== 'divide' || v !== 0, 'Cannot divide by zero');
    const result = operand[1] === 'add' ? n + v : operand[1] === 'subtract' ? n - v : operand[1] === 'multiply' ? n * v : operand[1] === 'divide' ? n / v : n % v;
    check(Number.isFinite(result), 'Number out of range'); return result;
  }
  check(false, `Unknown format “${operation}”. Use default, if, date, number, upper and other supported transforms.`);
}

function evaluateVariable(variable: ExpressionVariable, data: Data): string {
  const { path, operations, optional, calls = [] } = variable;
  let value = readField(data, path, getPath);
  const empty = value == null || String(value).trim() === '', tolerant = acceptsBlank(calls[0]);
  const node = /^nodes\.([\w-]+)/.exec(path)?.[1];
  const fallback = operations.find((op) => op.startsWith('default:') || op.startsWith('coalesce:'));
  if (tolerant) value ??= '';
  else if (fallback && empty) value = fallback.slice(fallback.indexOf(':') + 1);
  else if (optional && empty) value = '';
  else if (node) check(data.nodes && Object.hasOwn(data.nodes, node), `Node ${node} has no output on this path. Check its connection and branch.`);
  const last = path.split('.').pop()!;
  check(value !== undefined, `Missing field: ${path}${isMethodName(last) ? `. Add brackets: .${last}()` : ''}`);
  if (!fallback && !optional && !tolerant) check(value !== null && (Array.isArray(value) || String(value).trim() !== ''), `Empty field: ${path}`);
  // A blank field keeps its fallback; there is nothing to call a method on.
  if (!empty || tolerant) for (const call of calls) value = applyCall(value, call, data, getPath);
  if (calls.length && fallback && (value == null || value === '')) value = fallback.slice(fallback.indexOf(':') + 1);
  for (const op of operations) {
    if (isCallText(op) || op.startsWith('default:') || op.startsWith('coalesce:')) continue;
    value = format(value, op);
  }
  check(typeof value !== 'object' || Array.isArray(value) && false, `Select a field inside ${path}${Array.isArray(value) ? ' (for example [0].id)' : ''}`);
  if (value === null || value === undefined) return '';
  const rendered = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return rendered;
}

// Read-only paths and a bounded formatting pipeline, never evaluated as code.
/** Path selectors accept a stored path or a visual variable template. */
export function resolveFieldSelection(value: unknown, data: Data): any {
  const text = String(value ?? '');
  if (!text) return undefined;
  return /{{|}}/.test(text) ? interpolate(text, data) : getPath(data, text);
}

export function interpolate(text: string, data: Data): string {
  const source = String(text ?? '');
  if (!source.includes('{{') && !source.includes('}}')) return source;
  const parsed = parseExpression(source);
  if (!parsed.valid) {
    // Keep the historical error for unknown format operations.
    const bad = parsed.parts.find((part) => part.type === 'variable' && !part.valid) as ExpressionVariable | undefined;
    check(false, bad?.error || parsed.errors[0] || 'Invalid expression');
  }
  let size = 0;
  return parsed.parts.map((part) => {
    if (part.type === 'text') return part.text;
    const rendered = evaluateVariable(part, data);
    size += rendered.length;
    check(size <= 90000, 'Expression result is too large');
    return rendered;
  }).join('');
}

export type VariableState = 'resolved' | 'invalid' | 'unavailable';
export interface VariableResolution {
  raw: string;
  path: string;
  operations: string[];
  optional: boolean;
  state: VariableState;
  value: string;
  reason?: string;
  masked?: boolean;
}
export interface ExpressionResolution {
  text: string;
  value: string;
  status: VariableState;
  variables: VariableResolution[];
  error?: string;
}

export interface ResolveOptions {
  nodeIds?: Iterable<string>;
  maskPaths?: boolean;
}

/** Structured resolution used by previews. It never throws: each variable is
 *  green (resolved), red (invalid) or neutral (upstream node has not run). */
export function resolveExpression(text: string, data: Data, options: ResolveOptions = {}): ExpressionResolution {
  const source = String(text ?? '');
  const parsed = parseExpression(source);
  const nodeIds = options.nodeIds ? new Set(options.nodeIds) : undefined;
  const variables: VariableResolution[] = [];
  let failure = '';
  const rendered = parsed.parts.map((part) => {
    if (part.type === 'text') return part.text;
    const node = /^nodes\.([\w-]+)/.exec(part.path)?.[1];
    const masked = (options.maskPaths ?? true) && [...variablePaths(part), ...(part.calls || []).flatMap((call) =>
      [call.name, ...(call.args || []).map((arg) => 'value' in arg ? String(arg.value) : '')])].some(isSecretPath);
    try {
      if (!part.valid) throw new Error(part.error || 'Invalid expression');
      const upstreamMissing = node && !(data.nodes && Object.hasOwn(data.nodes, node));
      if (upstreamMissing && nodeIds?.has(node)) {
        const reason = `Node ${node} has not run yet`;
        variables.push({ raw: part.raw, path: part.path, operations: part.operations, optional: part.optional, state: 'unavailable', value: '', reason });
        if (!failure) failure = reason;
        return '';
      }
      let value: string;
      try { value = evaluateVariable(part, data); }
      catch (error: any) {
        if (upstreamMissing && nodeIds?.has(node!)) {
          const reason = `Node ${node} has not run yet`;
          variables.push({ raw: part.raw, path: part.path, operations: part.operations, optional: part.optional, state: 'unavailable', value: '', reason });
          if (!failure) failure = reason;
          return '';
        }
        throw error;
      }
      if (masked && value !== '') value = SECRET_MASK;
      variables.push({ raw: part.raw, path: part.path, operations: part.operations, optional: part.optional, state: 'resolved', value, ...(masked ? { masked: true } : {}) });
      return value;
    } catch (error: any) {
      const reason = String(error?.message || 'Invalid expression');
      variables.push({ raw: part.raw, path: part.path, operations: part.operations, optional: part.optional, state: 'invalid', value: '', reason });
      if (!failure) failure = reason;
      return '';
    }
  }).join('');
  const invalidReason = variables.find((v) => v.state === 'invalid')?.reason;
  const status: VariableState = invalidReason ? 'invalid' : failure ? 'unavailable' : 'resolved';
  const error = invalidReason || failure;
  return { text: source, value: rendered, status, variables, ...(error ? { error } : {}) };
}
