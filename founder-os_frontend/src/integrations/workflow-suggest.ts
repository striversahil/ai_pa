// What to offer while someone types inside {{ }}: fields first, then the methods
// that fit the type of whatever stands before the last dot.
import { METHODS, parseChain, type Method, type MethodType } from './workflow-methods';
import { parseVariable } from './workflow-expression';

export type SuggestField = { path: string; label: string; value?: string; type?: string };
export type Suggestion = {
  kind: 'field' | 'method'; label: string; detail: string; type: string;
  /** Replaces the typed part; the caret lands `caret` characters into it. */
  insert: string; caret: number;
};
export type Suggestions = { from: number; items: Suggestion[] };

const LIMIT = 40;
const DATE_VALUE = /^\d{4}-\d{2}-\d{2}([T ]|$)/;
const plain = (path: string) => path.replace(/^\$json\./, '').replace(/\[(\d+)\]/g, '.$1');

function typeOfField(field: SuggestField): MethodType {
  if (field.type === 'number' || field.type === 'decimal') return 'number';
  if (field.type === 'boolean' || field.type === 'array' || field.type === 'object') return field.type;
  if (field.value === undefined) return 'any'; // the step has not run yet
  return DATE_VALUE.test(field.value) ? 'date' : 'text';
}

/** The type at a path. Lists and groups are known only through their children. */
export function pathType(path: string, fields: SuggestField[]): MethodType | undefined {
  const key = plain(path);
  if (key === 'now') return 'date';
  const exact = fields.find((field) => plain(field.path) === key);
  if (exact) return typeOfField(exact);
  const child = fields.find((field) => plain(field.path).startsWith(`${key}.`));
  if (!child) return undefined;
  return /^\d+(\.|$)/.test(plain(child.path).slice(key.length + 1)) ? 'array' : 'object';
}

/** The type an expression ends with, or undefined when it does not start at a field. */
export function chainType(source: string, fields: SuggestField[]): MethodType | undefined {
  const text = source.trim().replace(/\?$/, '');
  const direct = pathType(text, fields);
  if (direct) return direct;
  let chain;
  try { chain = parseChain(text); } catch { return undefined; }
  let type = pathType(chain.path, fields);
  // `.length` reads as part of the path until a bracket appears.
  if (!type && chain.path.endsWith('.length') && ['text', 'date', 'array', 'any'].includes(pathType(chain.path.slice(0, -7), fields) ?? '')) type = 'number';
  for (const call of chain.calls) {
    if (!type) return undefined;
    const matches = METHODS.filter((method) => method.name === call.name);
    type = (matches.find((method) => method.on === type) || matches[0])?.returns ?? 'any';
  }
  return type;
}

export function methodsFor(type: MethodType): Method[] {
  // A stored date is text underneath, so both sets apply; an unknown value may be anything.
  const order: MethodType[] = type === 'date' ? ['date', 'text', 'any'] : type === 'any' ? ['text', 'number', 'date', 'array', 'any'] : [type, 'any'];
  const seen = new Set<string>();
  return order.flatMap((on) => METHODS.filter((method) => method.on === on)).filter((method) => !seen.has(method.name) && !!seen.add(method.name));
}

/** Where the innermost unfinished argument (or the whole expression) starts. */
function scan(text: string): { start: number; depth: number } | null {
  const starts = [0];
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') starts.push(i + 1);
    else if (c === ')') { if (starts.length > 1) starts.pop(); }
    else if (c === ',' && starts.length > 1) starts[starts.length - 1] = i + 1;
    else if (c === '|') return null; // the older format has its own settings
  }
  return quote ? null : { start: starts[starts.length - 1], depth: starts.length - 1 };
}

const methodItem = (method: Method): Suggestion => {
  const quotes = method.insert.indexOf('""'), brackets = method.insert.indexOf('()');
  return {
    kind: 'method', type: method.on, insert: method.insert, detail: method.hint,
    label: method.name === 'length' ? 'length' : `${method.name}(${method.params.join(', ')})`,
    caret: quotes >= 0 ? quotes + 1 : brackets >= 0 && method.params.length && !method.params[0].endsWith('?') ? brackets + 1 : method.insert.length,
  };
};
const fieldItem = (field: SuggestField): Suggestion =>
  ({ kind: 'field', type: typeOfField(field), label: field.label, detail: field.value ?? '', insert: field.path, caret: field.path.length });

/** `before` is the text between {{ and the caret. */
export function suggest(before: string, fields: SuggestField[]): Suggestions | null {
  const place = scan(before);
  if (!place) return null;
  const raw = before.slice(place.start), token = raw.trimStart(), from = before.length - token.length;
  const items: Suggestion[] = [];
  let at = from;
  if (/^[\w$.[\]-]*$/.test(token) && !(place.depth && (!token || /^-?\d/.test(token)))) {
    const query = plain(token).toLowerCase();
    const named = (field: SuggestField) => plain(field.path).toLowerCase();
    const found = fields.filter((field) => named(field) !== query && (named(field).includes(query) || field.label.toLowerCase().includes(query)));
    const first = found.filter((field) => named(field).startsWith(query));
    // Start's fields can be reached by two paths; offer the short one once.
    const labels = new Set<string>();
    items.push(...[...first, ...found.filter((field) => !first.includes(field))].filter((field) => !labels.has(field.label) && !!labels.add(field.label)).map(fieldItem));
    if (query && 'now'.startsWith(query) && query !== 'now') items.unshift({ kind: 'field', type: 'date', label: 'Now', detail: 'Current date and time', insert: 'now', caret: 3 });
  }
  const dot = place.depth ? null : /^([\s\S]*)\.\s*(\w*)$/.exec(token);
  const type = dot ? chainType(dot[1], fields) : undefined;
  if (dot && type) {
    const typed = dot[2].toLowerCase();
    const methods = methodsFor(type).filter((method) => method.name.toLowerCase().startsWith(typed) && !(type === 'object' && method.name === 'toString')).map(methodItem);
    // Children of a group are fields; anywhere else the dot means a method.
    const children = items.filter((item) => plain(item.insert).startsWith(`${plain(dot[1])}.`));
    at = before.length - dot[2].length;
    const short = children.map((item) => ({ ...item, insert: item.insert.slice(item.insert.length - plain(item.insert).length + plain(dot[1]).length + 1) }))
      .map((item) => ({ ...item, caret: item.insert.length }));
    return wrap(at, [...short, ...methods]);
  }
  return wrap(at, items);
}
const wrap = (from: number, items: Suggestion[]): Suggestions | null => items.length ? { from, items: items.slice(0, LIMIT) } : null;

/** The unfinished {{ that the caret is inside, if any. Returns where its text starts. */
export function openAt(source: string, caret: number): number | null {
  const start = source.lastIndexOf('{{', caret - 1);
  if (start < 0 || start + 2 > caret) return null;
  return /[{}]/.test(source.slice(start + 2, caret)) ? null : start + 2;
}

/** Add the missing }} when what was typed already reads as a complete expression. */
export function closeOpen(source: string, caret: number): { text: string; caret: number } | null {
  const start = openAt(source, caret);
  if (start === null || /^[^{}]*}}/.test(source.slice(caret))) return null;
  const inner = source.slice(start, caret);
  if (!inner.trim() || !parseVariable(inner).valid) return null;
  return { text: `${source.slice(0, caret)}}}${source.slice(caret)}`, caret: caret + 2 };
}

/** True while some {{ has no }} yet: that is typing, not a mistake. */
export const unfinished = (source: string) => /{{[^{}]*$/.test(source);
