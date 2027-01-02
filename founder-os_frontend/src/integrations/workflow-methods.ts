// Dot notation inside {{ }}: the grammar and the list of methods.
// mirror: founder-os_backend/src/modules/workflows/expression-methods.ts must be identical (guard: workflow-dot-notation).
// Nothing here runs code. A chain is a field path plus named calls with literal
// or field arguments; expression-call.ts implements each name.

export type MethodType = 'text' | 'number' | 'date' | 'boolean' | 'array' | 'object' | 'any';
export type CallArg = { value: string | number | boolean | null } | { path: string };
/** `args` is absent for a plain property such as `.length` or `.email`. */
export type Call = { text: string; name: string; args?: CallArg[] };
export type Chain = { path: string; optional: boolean; calls: Call[]; rest: string };
export type Method = { on: MethodType; name: string; params: string[]; returns: MethodType; hint: string; insert: string };

// [works on, signature, gives, description, text to insert when it differs]
const TABLE: [MethodType, string, MethodType, string, string?][] = [
  ['text', 'toUpperCase()', 'text', 'ALL CAPITALS'],
  ['text', 'toLowerCase()', 'text', 'all small letters'],
  ['text', 'toTitleCase()', 'text', 'Capital On Each Word'],
  ['text', 'toSentenceCase()', 'text', 'Capital on each sentence'],
  ['text', 'trim()', 'text', 'Remove spaces at both ends'],
  ['text', 'length', 'number', 'Number of characters'],
  ['text', 'toNumber()', 'number', 'Change text to a number'],
  ['text', 'toDateTime()', 'date', 'Change text to a date'],
  ['text', 'toBoolean()', 'boolean', 'Change text to true or false'],
  ['text', 'replace(old, new)', 'text', 'Replace the first match', 'replace("", "")'],
  ['text', 'replaceAll(old, new)', 'text', 'Replace every match', 'replaceAll("", "")'],
  ['text', 'slice(start, end?)', 'text', 'Take part of the text', 'slice(0, 10)'],
  ['text', 'split(separator)', 'array', 'Break text into a list', 'split(",")'],
  ['text', 'concat(text)', 'text', 'Add text to the end', 'concat("")'],
  ['text', 'padStart(length, fill?)', 'text', 'Fill the start to a fixed length', 'padStart(5, "0")'],
  ['text', 'includes(text)', 'boolean', 'Does it contain this text?', 'includes("")'],
  ['text', 'startsWith(text)', 'boolean', 'Does it start with this text?', 'startsWith("")'],
  ['text', 'endsWith(text)', 'boolean', 'Does it end with this text?', 'endsWith("")'],
  ['text', 'extractEmail()', 'text', 'Find the first email address'],
  ['text', 'extractUrl()', 'text', 'Find the first web address'],
  ['text', 'isEmail()', 'boolean', 'Is it an email address?'],
  ['text', 'isNumeric()', 'boolean', 'Is it a number?'],
  ['text', 'urlEncode()', 'text', 'Make it safe inside a link'],
  ['number', 'format()', 'text', 'Indian commas, such as 1,50,000'],
  ['number', 'round(decimals?)', 'number', 'Round to the nearest', 'round(2)'],
  ['number', 'floor()', 'number', 'Round down'],
  ['number', 'ceil()', 'number', 'Round up'],
  ['number', 'abs()', 'number', 'Drop the minus sign'],
  ['number', 'toFixed(decimals)', 'text', 'Keep fixed decimals', 'toFixed(2)'],
  ['number', 'add(number)', 'number', 'Add', 'add(1)'],
  ['number', 'subtract(number)', 'number', 'Subtract', 'subtract(1)'],
  ['number', 'multiply(number)', 'number', 'Multiply', 'multiply(2)'],
  ['number', 'divide(number)', 'number', 'Divide', 'divide(2)'],
  ['number', 'isEven()', 'boolean', 'Is it even?'],
  ['number', 'isOdd()', 'boolean', 'Is it odd?'],
  ['date', 'format(pattern?)', 'text', 'Write the date your way', 'format("dd MMM yyyy")'],
  ['date', 'plus(amount, unit)', 'date', 'Move forward in time', 'plus(1, "days")'],
  ['date', 'minus(amount, unit)', 'date', 'Move back in time', 'minus(1, "days")'],
  ['date', 'diffTo(date, unit?)', 'number', 'Time until another date', 'diffTo(now, "days")'],
  ['date', 'isBefore(date)', 'boolean', 'Is it earlier?', 'isBefore(now)'],
  ['date', 'isAfter(date)', 'boolean', 'Is it later?', 'isAfter(now)'],
  ['date', 'year()', 'number', 'Year'],
  ['date', 'month()', 'number', 'Month, 1 to 12'],
  ['date', 'day()', 'number', 'Day of the month'],
  ['date', 'hour()', 'number', 'Hour, 0 to 23'],
  ['date', 'isWeekend()', 'boolean', 'Is it Saturday or Sunday?'],
  ['boolean', 'toNumber()', 'number', 'true is 1, false is 0'],
  ['array', 'length', 'number', 'Number of items'],
  ['array', 'first()', 'any', 'First item'],
  ['array', 'last()', 'any', 'Last item'],
  ['array', 'join(separator?)', 'text', 'Join items into text', 'join(", ")'],
  ['array', 'pluck(field)', 'array', 'Keep one field of each item', 'pluck("")'],
  ['array', 'filter(field, value)', 'array', 'Keep items where a field matches', 'filter("", "")'],
  ['array', 'includes(value)', 'boolean', 'Is this item in the list?', 'includes("")'],
  ['array', 'sum(field?)', 'number', 'Total'],
  ['array', 'average(field?)', 'number', 'Average'],
  ['array', 'min(field?)', 'number', 'Smallest'],
  ['array', 'max(field?)', 'number', 'Largest'],
  ['array', 'sort(field?)', 'array', 'Sort from low to high'],
  ['array', 'reverse()', 'array', 'Reverse the order'],
  ['array', 'unique()', 'array', 'Remove repeats'],
  ['array', 'compact()', 'array', 'Remove empty items'],
  ['array', 'slice(start, end?)', 'array', 'Take part of the list', 'slice(0, 5)'],
  ['object', 'keys()', 'array', 'Field names'],
  ['object', 'values()', 'array', 'Field values'],
  ['object', 'hasField(name)', 'boolean', 'Does this field exist?', 'hasField("")'],
  ['any', 'ifEmpty(value)', 'any', 'Use this when empty', 'ifEmpty("")'],
  ['any', 'isEmpty()', 'boolean', 'Is it empty?'],
  ['any', 'isNotEmpty()', 'boolean', 'Is it filled in?'],
  ['any', 'toString()', 'text', 'Change to text'],
  ['any', 'toJsonString()', 'text', 'Change to JSON text'],
];

export const METHODS: Method[] = TABLE.map(([on, signature, returns, hint, insert]) => {
  const [, name, list] = /^(\w+)(?:\((.*)\))?$/.exec(signature)!;
  return { on, name, params: list ? list.split(', ') : [], returns, hint, insert: insert || signature.replace(/\(.*\)/, '()') };
});

const ARITY = new Map<string, { min: number; max: number }>();
for (const { name, params } of METHODS) {
  const min = params.filter((p) => !p.endsWith('?')).length, old = ARITY.get(name);
  ARITY.set(name, { min: Math.min(min, old?.min ?? min), max: Math.max(params.length, old?.max ?? 0) });
}
export const isMethodName = (name: string) => name !== 'length' && ARITY.has(name);
/** These answer for a blank field instead of stopping on it. */
export const acceptsBlank = (call?: Call) => !!call?.args && ['isEmpty', 'isNotEmpty', 'ifEmpty'].includes(call.name);
export const isCallText = (operation: string) => /^[.[]/.test(operation);
/** A bracket before the first | was never valid in the older format. */
export const hasCalls = (raw: string) => /^[^|]*\(/.test(raw);

export function parseChain(raw: string): Chain {
  let at = 0;
  const take = (pattern: RegExp) => {
    const sticky = new RegExp(pattern.source, 'y');
    sticky.lastIndex = at;
    const match = sticky.exec(raw);
    if (match) at = sticky.lastIndex;
    return match;
  };
  const fail = (message: string): never => { throw new Error(message); };
  const PATH = /\s*((?:\$json\.)?[\w-]+(?:\.[\w-]+|\[\d+\])*)/;
  function argument(): CallArg {
    take(/\s*/);
    const text = take(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/);
    if (text) return { value: (text[1] ?? text[2] ?? '').replace(/\\(.)/g, (_, c: string) => c === 'n' ? '\n' : c === 't' ? '\t' : c) };
    const number = take(/(-?\d+(?:\.\d+)?)(?=\s*[,)])/);
    if (number) return { value: Number(number[1]) };
    const word = take(/(true|false|null)(?=\s*[,)])/);
    if (word) return { value: word[1] === 'null' ? null : word[1] === 'true' };
    const path = take(PATH);
    return path ? { path: path[1] } : fail('Inside the brackets use text in quotes, a number, true, false or a field name.');
  }
  function call(name: string, start: number): Call {
    const limit = ARITY.get(name);
    if (!limit || name === 'length') fail(`“.${name}()” is not available. Type a dot to see what you can use.`);
    const args: CallArg[] = [];
    if (!take(/\s*\)/)) {
      do args.push(argument()); while (take(/\s*,/));
      if (!take(/\s*\)/)) fail(`Close the bracket of “.${name}(”.`);
    }
    if (args.length < limit!.min || args.length > limit!.max) {
      fail(`“.${name}()” needs ${limit!.min === limit!.max ? limit!.min : `${limit!.min} to ${limit!.max}`} value${limit!.max === 1 ? '' : 's'} in its brackets.`);
    }
    return { text: raw.slice(start, at).trim(), name, args };
  }
  const head = take(PATH) ?? fail('Start with a field name.');
  let path = head[1], optional = false;
  const calls: Call[] = [];
  if (take(/\s*\(/)) {
    const dot = path.lastIndexOf('.');
    if (dot < 1 || path === '$json.' + path.slice(dot + 1)) fail('Start with a field name, then a dot.');
    const name = path.slice(dot + 1);
    const start = raw.indexOf(path) + dot;
    path = path.slice(0, dot);
    calls.push(call(name, start));
  } else if (take(/\s*\?/)) optional = true;
  for (;;) {
    const start = at;
    const index = take(/\s*\[\d+\]/);
    if (index) { const text = index[0].trim(); calls.push({ text, name: text.slice(1, -1) }); continue; }
    const next = take(/\s*\.\s*([\w-]+)/);
    if (!next) break;
    calls.push(take(/\s*\(/) ? call(next[1], start) : { text: next[0].trim(), name: next[1] });
  }
  if (!take(/\s*(?=\||$)/)) fail(`Could not read “${raw.slice(at).trim().slice(0, 30)}”. Use field.method() and join steps with a dot.`);
  return { path, optional, calls, rest: raw.slice(at) };
}
