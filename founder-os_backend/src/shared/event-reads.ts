import { logStatement } from './core-log';

// An observation describes a successful statement, including a zero-row read.
// Never retain SQL text, literals, bound values, result rows or request data.
// Only attribute simple projections. Complex SQL gets a generic label.
export function readTarget(sql: string): string {
  const text = sql.replace(/^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)+/, '');
  if (!/^(?:SELECT|WITH)\b/i.test(text)) return '';
  if (/\b(?:core_log|hlp_log_(?:delivery|consumer|failure|archive)|hlp_resolution_queue|sqlite_master|sqlite_schema|CacheGen|EnquiryRowRev|EnquiryDataRev)\b/i.test(text)) return '';
  const match = /^SELECT\s+[\w\s".,*()]+?\s+FROM\s+["`\[]?([a-zA-Z_]\w*)\b/i.exec(text);
  return match?.[1] ?? 'query';
}

export async function recordReads(db: D1Database, tables: string[]): Promise<void> {
  if (!tables.length) return;
  try {
    const observations = tables.map(entityType => logStatement(db, {
      domain: 'database', eventType: 'database.read', entityType, entityId: '',
      actorType: 'UNKNOWN', source: 'SYSTEM', action: 'read',
    }));
    await db.batch(observations);
  } catch {
    // A telemetry failure must never turn an already committed batch into a retry.
    console.error('[capture] database read observations failed', tables.length);
  }
}
