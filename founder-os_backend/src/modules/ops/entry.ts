// modules/ops/entry.ts — the shape of a ledger row as the dispatcher sees it.
//
// Split out of dispatch.ts so `queue.ts` and `dispatch.ts` can both read it
// without importing each other (no cycle). Pure data + redaction, no IO.
export interface OpsEntry {
  id?: string;
  eventId?: string | null;
  eventType?: string;
  domain?: string;
  entityType?: string;
  entityId?: string;
  changes?: Record<string, unknown>;
  source?: string;
  actorId?: string;
  createdAt?: string;
  _rowid?: number;
}

const SENSITIVE_KEY = /^(phone|mobile|email|pan|gstin|aadhaar|account|accountNo|ifsc)$/i;

/** Mask known PII before any preview leaves a write path (§2.4 redact-at-write). */
export function redactChanges(changes: Record<string, unknown> | undefined | null): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(changes ?? {})) {
    out[k] = SENSITIVE_KEY.test(k) && v !== null && v !== undefined ? '***' : v;
  }
  return out;
}

/** A small, redacted preview for the admin console (never the raw payload). */
export function previewOf(entry: OpsEntry): string {
  try {
    return JSON.stringify({
      domain: entry.domain ?? '',
      source: entry.source ?? '',
      entityType: entry.entityType ?? '',
      entityId: entry.entityId ?? '',
      changes: redactChanges(entry.changes),
    }).slice(0, 2000);
  } catch {
    return '';
  }
}

export function safeParse(raw: unknown): Record<string, unknown> {
  try {
    const v = JSON.parse(String(raw ?? '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
