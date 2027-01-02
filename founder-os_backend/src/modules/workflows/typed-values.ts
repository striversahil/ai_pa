import { requireInput as check } from '../ap-flow/messaging/pure';
import { interpolate } from './expression-eval';
import type { Data, Step } from './registry';

export type TypedValueKind = 'integer' | 'number';

const TYPED_FIELDS: Record<string, TypedValueKind> = {
  amount: 'integer', hours: 'number', minutes: 'integer', before: 'integer', after: 'integer',
  ackMinutes: 'integer', headAfter: 'integer', timeout: 'integer', limit: 'integer',
  batchSize: 'integer', maxItems: 'integer', retries: 'integer', retryMinutes: 'integer',
  expires: 'integer', cap: 'integer',
};

function fieldLabel(key: string): string {
  return key.replace(/([A-Z])/g, ' $1').replace(/^./, (char) => char.toUpperCase());
}

export function isExpressionValue(value: unknown): value is string {
  return typeof value === 'string' && /{{|}}/.test(value);
}

export function resolveTypedValue(value: unknown, data: Data, kind: TypedValueKind, label: string): any {
  if (typeof value === 'number') {
    check(Number.isFinite(value), `${label} must be a number`);
    check(kind !== 'integer' || Number.isInteger(value), `${label} must be a whole number`);
    return value;
  }
  if (typeof value === 'string') {
    const resolved = value.includes('{{') ? interpolate(value, data) : value;
    const trimmed = resolved.trim();
    check(trimmed !== '', `${label} resolved to an empty value`);
    const n = Number(trimmed);
    check(Number.isFinite(n), `${label} must resolve to a number`);
    check(kind !== 'integer' || Number.isInteger(n), `${label} must resolve to a whole number`);
    return n;
  }
  return value;
}

/** Resolve any typed fields carrying an expression against the current record. */
export function resolveTypedNode(n: Step, data: Data): Step {
  let out: Step | undefined;
  for (const [key, kind] of Object.entries(TYPED_FIELDS)) {
    const value = (n as Data)[key];
    if (typeof value !== 'string') continue;
    const resolved = resolveTypedValue(value, data, kind, fieldLabel(key));
    if (!out) out = { ...n };
    out[key] = resolved;
  }
  return out ?? n;
}

export function typedFieldKeys(): string[] {
  return Object.keys(TYPED_FIELDS);
}
