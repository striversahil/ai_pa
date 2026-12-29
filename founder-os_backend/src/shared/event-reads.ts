import { logStatement } from './core-log';

// An observation describes a successful statement, including a zero-row read.
// Never retain SQL text, literals, bound values, result rows or request data.
// Only attribute simple projections. Complex SQL gets a generic label.
export function readTarget(sql: string): string {
  const text = sql.replace(/^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)+/, '');
  if (!/^(?:SELECT|WITH)\b/i.test(text)) return '';
  const sources = Array.from(text.replace(/'(?:''|[^'])*'|--[^\n]*|\/\*[\s\S]*?\*\//g, ' ')
    .matchAll(/\b(?:FROM|JOIN)\s+["`\[]?([a-zA-Z_]\w*)/gi), m => m[1]);
  if (sources.length && sources.every(source => /^(?:core_log|json_each|hlp_log_(?:delivery|consumer|failure|archive)|hlp_resolution_queue|sqlite_master|sqlite_schema|CacheGen|EnquiryRowRev|EnquiryDataRev)$/i.test(source))) return '';
  const match = /^SELECT\s+[\w\s".,*()]+?\s+FROM\s+["`\[]?([a-zA-Z_]\w*)\b/i.exec(text);
  return match?.[1] ?? 'query';
}

export function readObservation(db: D1Database, entityType: string, id?: string) {
  return logStatement(db, {
    id, domain: 'database', eventType: 'database.read', entityType, entityId: '',
    actorType: 'UNKNOWN', source: 'SYSTEM', action: 'read',
  });
}
