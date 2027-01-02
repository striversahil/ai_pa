// What each dot-notation method does. Names and arguments were already checked by
// expression-methods.ts; values are data, and nothing is ever evaluated as code.
import { requireInput as check } from '../ap-flow/messaging/pure';
import { kolkataDayString } from '../../shared/ist-time';
import type { Call } from './expression-methods';

type Read = (row: any, path: string) => any;
type Fn = (value: any, args: any[], read: Read) => any;
const MAX_TEXT = 90000;
const IST_MS = 330 * 60000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const UNIT_MS: Record<string, number> = { minute: 60000, hour: 3600000, day: 86400000, week: 604800000 };

const blank = (value: unknown) => value == null || (Array.isArray(value) ? !value.length
  : typeof value === 'object' ? !Object.keys(value).length : String(value).trim() === '');
const numeric = (value: unknown) => typeof value === 'number' || (typeof value === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(value));

function text(value: unknown): string {
  check(value != null && typeof value !== 'object', 'This works on text. Pick one field, or add .join(", ") to a list.');
  return String(value);
}
function num(value: unknown): number {
  check(numeric(value) && Number.isFinite(Number(value)), 'This works on a number. Add .toNumber() first if the value is text.');
  return Number(value);
}
function whole(value: unknown, max = MAX_TEXT): number {
  const n = num(value); check(Number.isInteger(n) && Math.abs(n) <= max, `Use a whole number up to ${max}`); return n;
}
function list(value: unknown): any[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') { try { const v = JSON.parse(value); if (Array.isArray(v)) return v; } catch { /* plain text */ } }
  check(false, 'This works on a list. Add .split(",") first if the value is text.');
}
/** Dates with no time mean midnight in India; a time with no zone is UTC, as stored. */
function date(value: unknown): Date {
  let source: string | number = typeof value === 'number' ? value : String(value ?? '').trim();
  if (typeof source === 'string') {
    const indian = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(source);
    if (indian) source = `${indian[3]}-${indian[2].padStart(2, '0')}-${indian[1].padStart(2, '0')}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(source)) source += 'T00:00:00+05:30';
    else if (/^\d{4}-\d{2}-\d{2}[T ][\d:.]+$/.test(source)) source = source.replace(' ', 'T') + 'Z';
    else check(/^\d{4}-\d{2}-\d{2}[T ]/.test(source), 'This works on a date, such as 2027-01-31 or 31/01/2027.');
  }
  const at = new Date(source);
  check(Number.isFinite(at.getTime()), 'That date does not exist.');
  return at;
}
/** The same instant with its India clock readable through the UTC getters. */
const ist = (value: unknown) => new Date(date(value).getTime() + IST_MS);

function pattern(value: unknown, layout: string): string {
  const d = ist(value), two = (n: number) => String(n).padStart(2, '0');
  const hour = d.getUTCHours(), twelve = hour % 12 || 12;
  const parts: Record<string, string | number> = {
    yyyy: d.getUTCFullYear(), yy: two(d.getUTCFullYear() % 100), MMMM: MONTHS[d.getUTCMonth()], MMM: MONTHS[d.getUTCMonth()].slice(0, 3),
    MM: two(d.getUTCMonth() + 1), M: d.getUTCMonth() + 1, dd: two(d.getUTCDate()), d: d.getUTCDate(),
    EEEE: DAYS[d.getUTCDay()], EEE: DAYS[d.getUTCDay()].slice(0, 3), HH: two(hour), H: hour, hh: two(twelve), h: twelve,
    mm: two(d.getUTCMinutes()), ss: two(d.getUTCSeconds()), a: hour < 12 ? 'AM' : 'PM',
  };
  check(layout.length <= 200, 'Date format is too long');
  // 'quoted' words stay as written; an unknown letter group is a mistake.
  return layout.replace(/'([^']*)'|[A-Za-z]+/g, (token, quoted) => {
    if (quoted !== undefined) return quoted;
    check(Object.hasOwn(parts, token), `Unknown date part “${token}”. Use parts such as dd MMM yyyy or hh:mm a.`);
    return String(parts[token]);
  });
}
function unitOf(raw: unknown): string {
  const unit = String(raw ?? 'days').toLowerCase().replace(/s$/, '');
  check(Object.hasOwn(UNIT_MS, unit) || unit === 'month' || unit === 'year', 'Use minutes, hours, days, weeks, months or years');
  return unit;
}
function shift(value: unknown, amount: unknown, rawUnit: unknown, sign: number): string {
  const unit = unitOf(rawUnit), count = num(amount) * sign;
  check(Math.abs(count) <= 1000000, 'That is too far away');
  let at = date(value).getTime();
  if (UNIT_MS[unit]) at += count * UNIT_MS[unit];
  else {
    check(Number.isInteger(count), `Use whole ${unit}s`);
    const d = new Date(at + IST_MS), day = d.getUTCDate();
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + count * (unit === 'year' ? 12 : 1));
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last)); at = d.getTime() - IST_MS; // 31 Jan + 1 month = 28 Feb
  }
  const out = new Date(at);
  check(Number.isFinite(at) && Number.isFinite(out.getTime()) && Math.abs(out.getUTCFullYear()) < 10000, 'That is too far away');
  return out.toISOString();
}
/** Put `glue` between parts, refusing before an oversized result is built. */
function glue(parts: unknown[], separator: string): string {
  const texts = parts.map((part) => part == null ? '' : typeof part === 'object' ? JSON.stringify(part) : String(part));
  check(texts.reduce((n, t) => n + t.length + separator.length, 0) <= MAX_TEXT, 'The result is too long');
  return texts.join(separator);
}
function numbers(value: unknown, field: unknown, read: Read): number[] {
  const rows = list(value); check(rows.length, 'The list is empty');
  return rows.map((row) => num(field ? read(row, String(field)) : row));
}
const order = (a: unknown, b: unknown) => String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true });
const finite = (n: number) => { check(Number.isFinite(n), 'Number out of range'); return n; };
function places(value: unknown, max = 10): number { const n = whole(value ?? 0, max); check(n >= 0, 'Use 0 or more decimals'); return n; }
function record(value: unknown): object {
  check(value && typeof value === 'object' && !Array.isArray(value), 'This works on a group of fields.'); return value as object;
}

const FUNCTIONS: Record<string, Fn> = {
  toUpperCase: (v) => text(v).toUpperCase(),
  toLowerCase: (v) => text(v).toLowerCase(),
  toTitleCase: (v) => text(v).toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase()),
  toSentenceCase: (v) => text(v).toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase()),
  trim: (v) => text(v).trim(),
  toNumber: (v) => typeof v === 'boolean' ? Number(v) : num(typeof v === 'string' ? v.replace(/[₹,\s]/g, '') : v),
  toDateTime: (v) => date(v).toISOString(),
  toBoolean: (v) => {
    if (typeof v === 'boolean') return v;
    check(/^(true|false|1|0|yes|no)$/i.test(text(v).trim()), 'Only true, false, yes, no, 1 or 0 can become true/false');
    return /^(true|1|yes)$/i.test(text(v).trim());
  },
  replace: (v, [from, to]) => text(v).replace(text(from), () => text(to)),
  replaceAll: (v, [from, to]) => { check(text(from), 'Say which text to replace'); return glue(text(v).split(text(from)), text(to)); },
  slice: (v, [start, end]) => (Array.isArray(v) ? v : text(v)).slice(whole(start), end === undefined ? undefined : whole(end)),
  split: (v, [separator]) => text(v).split(text(separator)).map((part) => part.trim()),
  concat: (v, [more]) => glue([text(v), text(more)], ''),
  padStart: (v, [length, fill]) => text(v).padStart(whole(length, 500), fill === undefined ? ' ' : text(fill)),
  includes: (v, [want]) => Array.isArray(v) ? v.some((row) => String(row) === String(want)) : text(v).toLowerCase().includes(text(want).toLowerCase()),
  startsWith: (v, [want]) => text(v).toLowerCase().startsWith(text(want).toLowerCase()),
  endsWith: (v, [want]) => text(v).toLowerCase().endsWith(text(want).toLowerCase()),
  // Bounded repeats keep these linear on long text.
  extractEmail: (v) => /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,5}/.exec(text(v))?.[0] ?? '',
  extractUrl: (v) => /https?:\/\/[^\s<>"']{1,2000}/i.exec(text(v))?.[0] ?? '',
  isEmail: (v) => /^[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,5}$/.test(text(v).trim()),
  isNumeric: (v) => numeric(v),
  urlEncode: (v) => encodeURIComponent(text(v)),
  format: (v, [layout]) => layout === undefined && numeric(v) ? num(v).toLocaleString('en-IN') : pattern(v, text(layout ?? 'dd MMM yyyy')),
  round: (v, [decimals]) => { const p = 10 ** places(decimals); return finite(Math.round((num(v) + Number.EPSILON * Math.sign(num(v))) * p) / p); },
  floor: (v) => Math.floor(num(v)),
  ceil: (v) => Math.ceil(num(v)),
  abs: (v) => Math.abs(num(v)),
  toFixed: (v, [decimals]) => num(v).toFixed(places(decimals)),
  add: (v, [n]) => finite(num(v) + num(n)),
  subtract: (v, [n]) => finite(num(v) - num(n)),
  multiply: (v, [n]) => finite(num(v) * num(n)),
  divide: (v, [n]) => { check(num(n) !== 0, 'Cannot divide by zero'); return finite(num(v) / num(n)); },
  isEven: (v) => num(v) % 2 === 0,
  isOdd: (v) => Math.abs(num(v) % 2) === 1,
  plus: (v, [amount, unit]) => shift(v, amount, unit, 1),
  minus: (v, [amount, unit]) => shift(v, amount, unit, -1),
  diffTo: (v, [other, rawUnit]) => {
    const unit = unitOf(rawUnit);
    if (UNIT_MS[unit]) return Math.round((date(other).getTime() - date(v).getTime()) / UNIT_MS[unit] * 100) / 100;
    const a = ist(v), b = ist(other);
    const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
    return unit === 'year' ? Math.trunc(months / 12) : months;
  },
  isBefore: (v, [other]) => date(v) < date(other),
  isAfter: (v, [other]) => date(v) > date(other),
  year: (v) => ist(v).getUTCFullYear(),
  month: (v) => ist(v).getUTCMonth() + 1,
  day: (v) => ist(v).getUTCDate(),
  hour: (v) => ist(v).getUTCHours(),
  isWeekend: (v) => [0, 6].includes(new Date(kolkataDayString(date(v))).getUTCDay()),
  first: (v) => list(v)[0] ?? '',
  last: (v) => list(v).at(-1) ?? '',
  join: (v, [separator]) => glue(list(v), separator === undefined ? ', ' : text(separator)),
  pluck: (v, [field]) => list(v).map((row) => read1(row, field)),
  filter: (v, [field, want]) => list(v).filter((row) => String(read1(row, field) ?? '').trim().toLowerCase() === String(want ?? '').trim().toLowerCase()),
  sum: (v, [field], read) => list(v).length ? finite(numbers(v, field, read).reduce((a, b) => a + b, 0)) : 0,
  average: (v, [field], read) => { const n = numbers(v, field, read); return finite(n.reduce((a, b) => a + b, 0) / n.length); },
  min: (v, [field], read) => numbers(v, field, read).reduce((a, b) => Math.min(a, b)),
  max: (v, [field], read) => numbers(v, field, read).reduce((a, b) => Math.max(a, b)),
  sort: (v, [field], read) => [...list(v)].sort((a, b) => field ? order(read(a, String(field)), read(b, String(field))) : order(a, b)),
  reverse: (v) => [...list(v)].reverse(),
  unique: (v) => [...new Map(list(v).map((row) => [JSON.stringify(row), row])).values()],
  compact: (v) => list(v).filter((row) => !blank(row)),
  keys: (v) => Object.keys(record(v)),
  values: (v) => Object.values(record(v)),
  hasField: (v, [name]) => Object.hasOwn(record(v), String(name)),
  ifEmpty: (v, [other]) => blank(v) ? other ?? '' : v,
  isEmpty: (v) => blank(v),
  isNotEmpty: (v) => !blank(v),
  toString: (v) => v && typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''),
  toJsonString: (v) => JSON.stringify(v ?? null),
};
function read1(row: any, field: unknown) {
  let value = row;
  for (const key of text(field).split('.')) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

/** Run one call or property on a value. `data` supplies field arguments. */
export function applyCall(value: any, call: Call, data: any, read: Read): any {
  if (!call.args) {
    if (call.name === 'length' && (typeof value === 'string' || Array.isArray(value))) return value.length;
    const next = value && typeof value === 'object' && Object.hasOwn(value, call.name) ? value[call.name] : undefined;
    check(next !== undefined, `“${call.text}” was not found on this value.`);
    return next;
  }
  check(Object.hasOwn(FUNCTIONS, call.name), `“.${call.name}()” is not available.`);
  const args = call.args.map((arg) => {
    if ('value' in arg) return arg.value;
    const found = readField(data, arg.path, read);
    check(found !== undefined, `Missing field: ${arg.path}. Put plain text in quotes.`);
    return found;
  });
  let out;
  try { out = FUNCTIONS[call.name](value, args, read); }
  catch (error: any) { check(false, `.${call.name}(): ${error?.message || 'could not be applied'}`); }
  check(typeof out !== 'string' || out.length <= MAX_TEXT, `.${call.name}(): the result is too long`);
  return out;
}

/** `now` is always available, and text has a length like a list does. */
export function readField(data: any, path: string, read: Read): any {
  const value = read(data, path), key = path.replace(/^\$json\./, '');
  if (value !== undefined) return value;
  if (key === 'now') return new Date().toISOString();
  if (key.endsWith('.length')) { const owner = read(data, key.slice(0, -7)); if (typeof owner === 'string') return owner.length; }
  return undefined;
}
