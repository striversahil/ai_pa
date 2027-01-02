// Lossless parser/serializer for workflow template expressions.
// External workflows keep their existing string form; the visual editor maps
// these parts to text and variable chips without changing untouched tokens.

import { hasCalls, isCallText, parseChain, type Call } from './expression-methods';

export const PATH_PATTERN = /^(?:\$json\.)?[\w-]+(?:\.[\w-]+|\[\d+\])*$/;
const NAMED = 'upper|lower|capitalize|trim|json|length|count|first|last|unique|sort|reverse|number|numeric|boolean|round|floor|ceil|date|weekday';
export const OPERATION_PATTERN = new RegExp(
  `^(?:${NAMED}|(?:add|subtract|multiply|divide|modulo):\\s*-?\\d+(?:\\.\\d+)?|(?:days|hours|minutes|weekdays|months):-?\\d+|(?:sum|avg|min|max|pluck|join|contains|startsWith|endsWith|equals|notEquals|replace|truncate|where|daysUntil|daysBetween|hoursBetween|if|default|coalesce):.+)$`,
);

export type ExpressionText = { type: 'text'; text: string };
export type ExpressionVariable = {
  type: 'variable';
  raw: string;
  path: string;
  operations: string[];
  optional: boolean;
  calls?: Call[];
  valid: boolean;
  error?: string;
};
export type ExpressionPart = ExpressionText | ExpressionVariable;
export type ParsedExpression = {
  source: string;
  parts: ExpressionPart[];
  valid: boolean;
  errors: string[];
};

export function formatVariable(path: string, operations: string[] = [], optional = false): string {
  const calls = operations.filter(isCallText), pipes = operations.filter((op) => !isCallText(op));
  return `{{${path}${optional ? '?' : ''}${calls.join('')}${pipes.length ? ' | ' + pipes.join(' | ') : ''}}}`;
}

/** `client.trim().toUpperCase() | default:none`: calls first, then older formats. */
function parseCalls(raw: string): ExpressionVariable {
  const shell = { type: 'variable' as const, raw: `{{${raw}}}`, operations: [], optional: false };
  try {
    const { path, optional, calls, rest } = parseChain(raw);
    const operations = [...calls.map((call) => call.text), ...rest.split('|').slice(1).map((value) => value.trim())];
    const older = parseVariable(`${path}${rest}`);
    const error = older.error || (operations.length > 20 ? 'Use at most 20 steps in one expression.' : '');
    return { ...shell, path, operations, optional, calls, valid: !error, ...(error ? { error } : {}) };
  } catch (error) {
    return { ...shell, path: raw.trim(), valid: false, error: `Invalid expression: ${error instanceof Error ? error.message : raw}` };
  }
}

/** Every field a variable reads, including those used as arguments. */
export function variablePaths(variable: ExpressionVariable): string[] {
  return [variable.path, ...(variable.calls || []).flatMap((call) => (call.args || []).flatMap((arg) => 'path' in arg ? [arg.path] : []))];
}

export function parseVariable(raw: string): ExpressionVariable {
  if (hasCalls(raw)) return parseCalls(raw);
  const [rawPath, ...operations] = raw.split('|').map((value) => value.trim());
  const optional = rawPath.endsWith('?');
  const path = optional ? rawPath.slice(0, -1) : rawPath;
  let error = '';
  if (!PATH_PATTERN.test(path) || operations.length > 10) {
    error = `Invalid expression: {{${raw}}}. Select a field or use a dot path.`;
  } else {
    const bad = operations.find((op) => !OPERATION_PATTERN.test(op));
    if (bad !== undefined) {
      error = `Unknown format “${bad}”. Use default, if, date, number, upper and other supported transforms.`;
    }
  }
  return {
    type: 'variable',
    raw: `{{${raw}}}`,
    path,
    operations,
    optional,
    valid: !error,
    ...(error ? { error } : {}),
  };
}

/** Parse without rejecting malformed input. Every source round-trips exactly. */
export function parseExpression(source: string): ParsedExpression {
  const text = String(source ?? '');
  const parts: ExpressionPart[] = [];
  const errors: string[] = [];
  const pattern = /{{([^{}]*)}}/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const literal = text.slice(last, match.index);
    if (literal) {
      if (/{{|}}/.test(literal)) errors.push('Unmatched expression braces. Use {{field}}.');
      parts.push({ type: 'text', text: literal });
    }
    const variable = parseVariable(match[1]);
    if (!variable.valid && variable.error) errors.push(variable.error);
    parts.push(variable);
    last = match.index + match[0].length;
  }
  const tail = text.slice(last);
  if (tail) {
    if (/{{|}}/.test(tail)) errors.push('Unmatched expression braces. Use {{field}}.');
    parts.push({ type: 'text', text: tail });
  }
  if (!parts.length) parts.push({ type: 'text', text: '' });
  const unique = [...new Set(errors)];
  return { source: text, parts, valid: unique.length === 0, errors: unique };
}

/** Serialize parts; untouched legacy variables keep their original whitespace. */
export function serializeExpression(parts: ExpressionPart[]): string {
  return parts.map((part) => {
    if (part.type === 'text') return part.text;
    return part.raw || formatVariable(part.path, part.operations, part.optional);
  }).join('');
}

/** A newly created variable has no raw spelling yet, so it uses canonical form. */
export function variablePart(path: string, operations: string[] = [], optional = false): ExpressionVariable {
  const raw = formatVariable(path, operations, optional);
  return parseVariable(raw.slice(2, -2));
}
