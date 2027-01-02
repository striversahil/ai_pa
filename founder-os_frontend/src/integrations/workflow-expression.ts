// Mirror: modules/workflows/expression-codec.ts. The visual editor needs the
// same lossless token rules as publication and execution; keep this test-aligned.
export const PATH_PATTERN = /^(?:\$json\.)?[\w-]+(?:\.[\w-]+|\[\d+\])*$/;
const NAMED = 'upper|lower|capitalize|trim|json|length|count|first|last|unique|sort|reverse|number|numeric|boolean|round|floor|ceil|date|weekday';
export const OPERATION_PATTERN = new RegExp(
  `^(?:${NAMED}|(?:add|subtract|multiply|divide|modulo):\\s*-?\\d+(?:\\.\\d+)?|(?:days|hours|minutes|weekdays|months):-?\\d+|(?:sum|avg|min|max|pluck|join|contains|startsWith|endsWith|equals|notEquals|replace|truncate|where|daysUntil|daysBetween|hoursBetween|if|default|coalesce):.+)$`,
);

export type ExpressionText = { type: 'text'; text: string };
export type ExpressionVariable = {
  type: 'variable'; raw: string; path: string; operations: string[]; optional: boolean; valid: boolean; error?: string;
};
export type ExpressionPart = ExpressionText | ExpressionVariable;
export type ParsedExpression = { source: string; parts: ExpressionPart[]; valid: boolean; errors: string[] };

export function formatVariable(path: string, operations: string[] = [], optional = false): string {
  return `{{${path}${optional ? '?' : ''}${operations.length ? ' | ' + operations.join(' | ') : ''}}}`;
}

export function parseVariable(raw: string): ExpressionVariable {
  const [rawPath, ...operations] = raw.split('|').map((value) => value.trim());
  const optional = rawPath.endsWith('?');
  const path = optional ? rawPath.slice(0, -1) : rawPath;
  let error = '';
  if (!PATH_PATTERN.test(path) || operations.length > 10) {
    error = `Invalid expression: {{${raw}}}. Select a field or use a dot path.`;
  } else {
    const bad = operations.find((op) => !OPERATION_PATTERN.test(op));
    if (bad !== undefined) error = `Unknown format “${bad}”. Use default, if, date, number, upper and other supported transforms.`;
  }
  return { type: 'variable', raw: `{{${raw}}}`, path, operations, optional, valid: !error, ...(error ? { error } : {}) };
}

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

export function serializeExpression(parts: ExpressionPart[]): string {
  return parts.map((part) => part.type === 'text' ? part.text : part.raw || formatVariable(part.path, part.operations, part.optional)).join('');
}

export function variablePart(path: string, operations: string[] = [], optional = false): ExpressionVariable {
  return parseVariable(formatVariable(path, operations, optional).slice(2, -2));
}

/** Node ids are stable keys; changing a node's display label never changes refs. */
export function nodeVariablePath(nodeId: string, field = ''): string {
  return field ? `nodes.${nodeId}.${field}` : `nodes.${nodeId}`;
}

export function insertVariableAt(source: string, path: string, offset = source.length, operations: string[] = [], optional = false): string {
  const safe = Math.max(0, Math.min(source.length, offset));
  const token = variablePart(path, operations, optional).raw;
  return source.slice(0, safe) + token + source.slice(safe);
}

export function removeVariableAt(source: string, index: number): string {
  const parsed = parseExpression(source);
  let seen = 0;
  const parts = parsed.parts.filter((part) => {
    if (part.type !== 'variable') return true;
    if (seen++ === index) return false;
    return true;
  });
  return serializeExpression(parts);
}

export function updateVariableAt(source: string, index: number, patch: { path?: string; operations?: string[]; optional?: boolean }): string {
  const parsed = parseExpression(source);
  let seen = 0;
  const parts = parsed.parts.map((part) => {
    if (part.type !== 'variable') return part;
    if (seen++ !== index) return part;
    return variablePart(patch.path ?? part.path, patch.operations ?? part.operations, patch.optional ?? part.optional);
  });
  return serializeExpression(parts);
}

/** Convert a template with chips into readable plain text for Fixed mode. */
export function plainFromTemplate(source: string, fallback: (variable: ExpressionVariable) => string = (variable) => variable.path): string {
  return parseExpression(source).parts.map((part) => part.type === 'text' ? part.text : fallback(part)).join('');
}
