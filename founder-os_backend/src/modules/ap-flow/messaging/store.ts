import { pagedQuery, searchClause, type PageRequest } from '../../../shared/paging';
import { afterDays, destination, requireInput, scheduleInput, type Config, type Kind } from './pure';
import { record } from './audit';

export interface Rule { kind: Kind; enabled: number; instanceKey: string; since: string; version: string; config: Config }
export interface Job { id: string; ref: string; kind: Kind; state: string; due: string; phone: string; label: string; cadence: number; sent: number; custom: number; updatedAt: string; reason: string }
export async function rules(db: any): Promise<Rule[]> {
  const r = await db.prepare('SELECT * FROM hlp_apflow_rule').all();
  return r.results.map((row: any) => ({ ...row, config: JSON.parse(row.config) }));
}

export async function publish(db: any, actor: string, kind: Kind, account: string, config: Config, enabled: boolean) {
  const now = new Date().toISOString();
  const write = db.prepare(`INSERT INTO hlp_apflow_rule(kind,enabled,instanceKey,config,since,version) VALUES(?,?,?,?,?,?)
    ON CONFLICT(kind) DO UPDATE SET enabled=excluded.enabled,instanceKey=excluded.instanceKey,config=excluded.config,
    since=CASE WHEN hlp_apflow_rule.enabled=0 THEN excluded.since ELSE hlp_apflow_rule.since END, version=excluded.version`)
    .bind(kind, +enabled, account, JSON.stringify(config), now, crypto.randomUUID());
  const changes = [write];
  if (enabled && kind === 'followup') changes.push(db.prepare(`UPDATE hlp_apflow_job SET cadence=?,due=?,updatedAt=?
    WHERE kind='followup' AND custom=0 AND state='scheduled'`).bind(config.days, afterDays(new Date(), config.days, config.time), now));
  await record(db, actor, kind, 'publish', changes, { enabled, account, templateId: config.template.id });
}

const QUOTES = `SELECT q.id ref,q.quoteNo label,q.sentAt stamp,q.contactPhone,q.status,q.updatedAt,q.clientName client,
  q.contactName contact,q.region,q.quoteNo,q.total,q.issuedBy salesperson FROM core_quote q`;
const SHIPMENTS = `SELECT p.id ref,p.soNumber label,p.createdAt stamp,p.day,p.invoiceId,o.soNumber orderNo,
  o.customerName client,o.salesperson,o.status,o.region,o.value total,
  COALESCE(NULLIF(q.contactPhone,''),json_extract(cu.phonesJson,'$[0]'),'') contactPhone,
  COALESCE(NULLIF(q.contactName,''),cu.contactPerson,'') contact,
  f.fileName invoiceFile,f.kvKey FROM CrmDispatchProof p JOIN CrmSalesOrder o ON o.id=p.soId AND o.soNumber=p.soNumber
  LEFT JOIN core_quote q ON q.soId=o.id AND q.status='accepted' AND q.customerId=o.customerId
  LEFT JOIN core_customer cu ON cu.id=o.customerId
  LEFT JOIN SoAttachment f ON f.id=p.invoiceId AND f.soNumber=o.soNumber AND f.kind='invoice'`;

export async function facts(db: any, kind: Kind, ref: string) {
  const dispatch = kind === 'dispatch';
  const rows = (await db.prepare(dispatch ? `${SHIPMENTS} WHERE p.id=? LIMIT 2` : `${QUOTES} WHERE q.id=?`).bind(ref).all()).results;
  requireInput(rows.length === 1, 'Missing or ambiguous transaction');
  const row = rows[0];
  requireInput(dispatch ? !['cancelled','void'].includes(row.status) : row.status === 'sent', 'Transaction is no longer active');
  return row;
}

export function eligible(rule: Rule, row: any) {
  return (!rule.config.region || row.region === rule.config.region) && Number(row.total) >= rule.config.minimum;
}

function initialDue(kind: Kind, config: Config, at: Date) {
  // Short initial grace lets the quote writer pause delivery from the drawer.
  if (kind === 'quotation') return new Date(at.getTime() + 180000).toISOString();
  return kind === 'followup' ? afterDays(at, config.days, config.time) : at.toISOString();
}

function insertJob(db: any, r: Rule, row: any, now: Date) {
  return db.prepare(`INSERT OR IGNORE INTO hlp_apflow_job(id,kind,ref,label,phone,due,cadence,updatedAt)
    VALUES (?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),r.kind,row.ref,row.label,destination(row.contactPhone),
      initialDue(r.kind,r.config,now),r.config.days,now.toISOString());
}

/** Reconcile committed rows, including quotes created directly as Sent. Never replay old business events on activation. */
export async function enrol(db: any, rule: Rule, now: Date) {
  const dispatch = rule.kind === 'dispatch';
  const source = dispatch ? SHIPMENTS : QUOTES;
  const where = dispatch ? `status NOT IN ('cancelled','void')` : `status='sent'`;
  const result = await db.prepare(`SELECT s.* FROM (${source}) s WHERE ${where} AND julianday(stamp)>=julianday(?)
    AND (?='' OR region=?) AND total>=? AND NOT EXISTS(SELECT 1 FROM hlp_apflow_job j WHERE j.kind=? AND j.ref=s.ref)
    ORDER BY stamp LIMIT 25`).bind(rule.since,rule.config.region,rule.config.region,rule.config.minimum,rule.kind).all();
  if (result.results.length) await db.batch(result.results.map((row: any) => insertJob(db, rule, row, now)));
  return result.results.length;
}

export async function jobsPage(db: any, query: PageRequest) {
  const search = searchClause(['label','kind','state','phone'],query.q);
  return pagedQuery<Job>(db, { select:'*', from:'hlp_apflow_job', where: search.sql ? [search.sql] : [],
    binds:search.binds, orderBy:`CASE WHEN state IN ('scheduled','held','uncertain') THEN 0 ELSE 1 END,due,id` },query);
}

export async function quoteSchedules(db: any, id: string) {
  const row = await facts(db,'quotation',id);
  const jobs: Job[] = (await db.prepare(`SELECT * FROM hlp_apflow_job WHERE ref=? AND kind<>'dispatch'`).bind(id).all()).results;
  return (await rules(db)).filter(r => r.kind !== 'dispatch' && r.enabled && eligible(r,row)).flatMap(r => {
    const job = jobs.find(j => j.kind === r.kind);
    const historic = Date.parse(row.stamp) < Date.parse(r.since);
    if (!job && historic && r.kind === 'quotation') return [];
    return [{ kind:r.kind, state:job?.state || (historic ? 'not enrolled' : 'scheduled'), sent:job?.sent ?? 0,
      limit:r.config.limit, days:job?.cadence ?? r.config.days, time:r.config.time, due:job?.due || '',
      reason:job?.reason || '', version:job?.updatedAt || '', document:r.config.template.header_type === 'DOCUMENT' }];
  });
}

export async function changeSchedule(db: any, id: string, actor: string, input: any) {
  const now = new Date();
  const { kind, mode, days, due } = scheduleInput(input,now);
  const r = (await rules(db)).find(x => x.kind === kind && x.enabled);
  const row = await facts(db,kind,id);
  requireInput(r && eligible(r,row),'Automation unavailable');
  const current = (await quoteSchedules(db,id)).find(j => j.kind === kind);
  requireInput(current && current.sent < current.limit && !['sending','uncertain','stopped','complete'].includes(current.state), 'This schedule cannot be changed');
  requireInput(input.version === current.version,'Schedule changed. Refresh and retry.');
  const cadence = mode === 'default' ? r.config.days : days;
  const next = due || initialDue(kind,r.config,now);
  const state = mode === 'pause' ? 'paused' : 'scheduled';
  const stamp = now.toISOString();
  const changes = current.version ? [db.prepare(`UPDATE hlp_apflow_job SET state=?,custom=?,cadence=?,due=?,updatedAt=?,reason=''
    WHERE kind=? AND ref=? AND updatedAt=? AND state IN ('scheduled','paused','held')`)
    .bind(state, +(mode !== 'default'),cadence,next,stamp,kind,id,current.version)] : [
    db.prepare(`INSERT INTO hlp_apflow_job(id,kind,ref,label,phone,state,due,cadence,custom,updatedAt)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(),kind,id,row.label,destination(row.contactPhone),
      state,next,cadence,+(mode !== 'default'),stamp),
  ];
  requireInput(await record(db, actor, id, 'schedule', changes, { kind,mode,cadence,next }), 'Schedule changed. Refresh and retry.');
  return quoteSchedules(db,id);
}
