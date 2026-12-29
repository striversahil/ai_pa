import { attachLocalQuoteState } from '../../enquiries/quote-state';
import { simulate } from './simulation';
import { isProcurementPendingEnquiry } from '../../enquiries/queues';

const events = ['enquiry.created','enquiry.updated','enquiry.reopened','enquiry.concluded',
  'enquiry.sent_for_rates','enquiry.rates_received'];
type Facts = { addedUnquoted?: number; submitted?: boolean; revision?: boolean; rateStatus?: string; version?: string };
type Condition = { field: keyof Facts; value: string | boolean | number };
const valid = (c: Condition) => {
  if (!c) return false;
  switch (c.field) {
    case 'revision': case 'submitted': return typeof c.value === 'boolean';
    case 'addedUnquoted': return Number.isSafeInteger(c.value) && Number(c.value) > 0;
    case 'rateStatus': return typeof c.value === 'string' && c.value.length <= 40;
    default: return false;
  }
};

export function classifyFacts(facts: Facts, conditions: Condition[], any: boolean) {
  if (!facts?.version) return 'unknown';
  const results = conditions.map(({field,value}) => facts[field] === undefined ? null :
    field === 'addedUnquoted' ? Number(facts[field]) >= Number(value) : facts[field] === value);
  if (results.includes(!any ? false : true)) return any ? 'match' : 'skip';
  return results.includes(null) ? 'unknown' : any ? 'skip' : 'match';
}

// Read-only shadow evaluation. Never run the legacy queue backfill on a preview.
export async function pilotPreview(db: D1Database, body: any) {
  const { eventType, conditions, cursor = 0, mode = 'all', entityId = '' } = body ?? {};
  if (!events.includes(eventType) || !Array.isArray(conditions) || conditions.length > 8 ||
      !conditions.every(valid) || !['all','any'].includes(mode) || !Number.isSafeInteger(cursor) ||
      cursor < 0 || typeof entityId !== 'string' || entityId.length > 120) throw new Error('Invalid preview');
  const ceiling = cursor || Number(await db.prepare('SELECT MAX(rowid) AS n FROM core_log').first('n') ?? 0);
  const query = db.prepare(`SELECT rowid AS seq,id,entityId,createdAt,changesJson FROM core_log
    WHERE rowid<=? AND domain='enquiry' AND eventType=? ${entityId ? 'AND entityId=?' : ''}
    ORDER BY rowid DESC LIMIT 26`).bind(ceiling,eventType,...(entityId ? [entityId] : []));
  const { results } = await query.all<any>();
  const candidates = results.slice(0,25).map(row => {
    let facts: Facts = {};
    try { facts = JSON.parse(row.changesJson); } catch { /* legacy evidence */ }
    return { sequence: row.seq, source: row.id, enquiry: row.entityId, at: row.createdAt,
      evidence: classifyFacts(facts,conditions,mode === 'any') };
  }).filter(r => r.evidence !== 'skip');
  const ids = [...new Set(candidates.map(r => r.enquiry))];
  const current = new Map<string,any>();
  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    const { results: rows } = await db.prepare(`SELECT id,updatedAt,rateStatus,items,sentRevisionAt,procurementSubmittedAt
      FROM Enquiry WHERE unqualifiedAt='' AND id IN (${marks})`).bind(...ids).all<any>();
    await attachLocalQuoteState(rows,{strict:true});
    for (const row of rows) {
      try {
        row.items = JSON.parse(row.items);
        if (Array.isArray(row.items) && isProcurementPendingEnquiry(row)) current.set(row.id,row.updatedAt);
      } catch { /* missing evidence is never permission to act */ }
    }
  }
  const seen = new Set();
  const rows = candidates.map(r => {
      const version = current.get(r.enquiry);
      const status = !version ? 'no confirmed open work' : seen.has(r.enquiry) ? 'same current request' :
        r.evidence === 'unknown' ? 'current work only' : 'verified match';
      seen.add(r.enquiry);
      return {...r, status, version: version ?? null};
    });
  const simulation = body.selection === undefined ? undefined : await simulate(db,body,rows);
  return { shadow:true, ceiling, next:results[25]?.seq ?? null, rows, simulation };
}
