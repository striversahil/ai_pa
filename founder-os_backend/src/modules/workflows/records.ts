import { buildLiveInvoices,buildCustomerAgeing } from '../../automations/debtors-tracker/ledger';
import { kolkataDayString } from '../../shared/ist-time';
import { parseApflowInboundMessage } from '../ap-flow/pure';
import { facts } from '../ap-flow/messaging/store';
import { destination } from '../ap-flow/messaging/pure';
import { sources,context,interpolate,matches,type Source,type Step,type Data } from './engine';
import { taskLifecycle } from './events';
import { recordFree } from './inputs';
import { stageMove,stageMoves } from './stage-moves';
import { pagedQuery,searchClause,type PageRequest } from '../../shared/paging';
import { resolveTypedNode } from './typed-values';
import { requireInput as check } from '../ap-flow/messaging/pure';

// Static projections only. Neither a graph nor a fixture supplies SQL identifiers.
const select = {
  event:'id,eventType,entityId,entityType,source,domain,actorId,createdAt',
  work:'id,title,status,priority,category,assigneeId,dueAt,createdAt,updatedAt,completedAt,entityType,entityId',
  quotation:'id,quoteNo number,status,total,currency,createdAt,issuedAt,sentAt,declinedAt,acceptedAt,clientName client,contactName contact,contactPhone phone,contactEmail email,issuedBy salesperson,region,customerId,soNumber,enquiryId',
  customer:`id,displayName client,contactPerson contact,notes,json_extract(phonesJson,'$[0]') phone,json_extract(emailsJson,'$[0]') email,status,customerType,pipelineStage,district,state,region,gstin,estimateCount,salesOrderCount,lastSalesOrderDate,createdAt,updatedAt`,
  order:'id,soNumber number,customerName client,customerId,value total,status,paidStatus,shippedStatus,invoicedStatus,region,salesperson,createdAt,updatedAt',
  enquiry:'id,enquiryNumber number,clientCompany client,contactName contact,contactPhone phone,contactEmail email,location regionName,status,rateStatus,priority,createdAt,updatedAt',
  lead:'id,leadNo number,clientCompany client,contactName contact,contactPhone phone,contactEmail email,region,status,stage,sourceName,productText,createdAt,updatedAt',
  dispatch:'id,createdAt', payments:'id,customerName client,phone,email,region,whatsappOptIn,promisedDate,masterCustomerId customerId',
  inbox:'id,rawPayload,receivedAt createdAt',
};
const where:Partial<Record<Source,string>>={event:`domain NOT IN ('database','api-access')`,customer:`COALESCE(tombstonedAt,'')=''`,enquiry:`unqualifiedAt = ''`,
  inbox:`(source='ap_flow' OR source GLOB 'ap_flow:*') AND eventType='message.inbound'`};
export function changedField(source:Source,field:string) {
  const pairs=select[source].split(',');
  const match=pairs.find(s=>s.endsWith(' '+field));
  if(source==='customer' && ['email','phone'].includes(field)) return field+'sJson';
  return match?.split(' ')[0]||field;
}
async function balance(db:any,row:Data,now:Date) {
  const [invoices,receipts]=await Promise.all([
    db.prepare('SELECT * FROM DebtorInvoice WHERE deleted=0 AND customerName=?').bind(row.client).all(),
    db.prepare(`SELECT * FROM PaymentCollection WHERE deleted=0 AND (customerName=? OR resolvedInvoiceId IN
      (SELECT id FROM DebtorInvoice WHERE customerName=? AND deleted=0))`).bind(row.client,row.client).all(),
  ]);
  const {liveInvoices,advanceByCustomer}=buildLiveInvoices(invoices.results,receipts.results,kolkataDayString(now));
  const amount=buildCustomerAgeing(liveInvoices,advanceByCustomer).find(v=>v.customerName===row.client);
  const overdueAmount=Math.max(0,amount?.netDue||0);
  return {...row,...amount,overdueAmount,status:overdueAmount?'overdue':'clear'};
}
export async function load(db:any,source:Source,ref:string,now:Date):Promise<Data|null> {
  const row=await db.prepare(`SELECT ${select[source]} FROM ${sources[source]} WHERE id=? AND ${where[source]||'1'}`).bind(ref).first();
  if(!row) return null;
  return project(db,source,row,now);
}
async function project(db:any,source:Source,row:Data,now:Date):Promise<Data|null> {
  const ref=row.id;
  if(source==='payments') return balance(db,row,now);
  if(source==='dispatch') {
    const d=await facts(db,'dispatch',ref);
    return {...row,number:d.orderNo,client:d.client,contact:d.contact,phone:d.contactPhone,total:d.total,region:d.region,status:d.status,invoiceFile:d.invoiceFile,salesperson:d.salesperson};
  }
  if(source==='inbox') {
    const raw=JSON.parse(row.rawPayload),m=parseApflowInboundMessage(raw);
    return m?{id:ref,phone:m.contactPhone,client:m.contactName,message:m.body,type:raw.data?.message?.type,createdAt:row.createdAt}:null;
  }
  return row;
}
export async function current(db:any,t:Step,ref:string,started:string,now:Date,vars:Data={}) {
  if(recordFree(t)) return context('input',{...vars,replied:false},started);
  const raw=await load(db,t.source,ref,now);
  if(!raw) return null;
  if(raw.customerId) raw.customer=await load(db,'customer',raw.customerId,now);
  if(t.source==='order') {raw.phone=raw.customer?.phone;raw.email=raw.customer?.email;}
  const phone=destination(raw.phone);
  const last=phone && await db.prepare(`SELECT 1 FROM hlp_ingested_data WHERE ${where.inbox} AND julianday(receivedAt)>julianday(?)
    AND replace(COALESCE(json_extract(rawPayload,'$.data.conversation.phone'),''),'+','')=? LIMIT 1`).bind(started,phone).first();
  return context(t.source,{...raw,...vars,replied:!!last},started);
}
export function previewRecords(db:any,source:Source,req:PageRequest) {
  check(Object.hasOwn(sources,source),'Choose a CRM source');
  const columns:Record<Source,string[]>={
    event:['eventType','entityId'],
    work:['title','status'],
    quotation:['quoteNo','clientName'],customer:['displayName'],lead:['leadNo','clientCompany'],
    enquiry:['enquiryNumber','clientCompany'],order:['soNumber','customerName'],payments:['customerName'],
    dispatch:['createdAt'],inbox:['receivedAt'],
  };
  const cols=columns[source],filter=searchClause(['id',...cols],req.q);
  return pagedQuery(db,{
    select:`id,${cols.map(c=>`COALESCE(${c},'')`).join("||' · '||")} AS label`,
    from:sources[source],where:[where[source]||'',filter.sql],binds:filter.binds,orderBy:'rowid DESC',
  },req);
}

// Push simple, allow-listed predicates into SQL so large CRM tables are not
// fetched row-by-row just to discard non-matching records. Computed or linked
// fields still run through matches() after projection.
function selectColumns(source:Source):Record<string,string> {
  const out:Record<string,string>={};
  for(const part of select[source].split(',')){
    const pieces=part.trim().split(/\s+/),expr=pieces[0],alias=pieces[1]||pieces[0];
    out[alias]=expr;out[alias.split('.').pop()||alias]=expr;
  }
  return out;
}
function pushdown(node:Step,source:Source,parent:Data,now:Date):{sql:string;binds:unknown[];complete:boolean}|null {
  const rules:Data[]=node.rules||[];
  if(!rules.length) return {sql:'1',binds:[],complete:true};
  const cols=selectColumns(source);
  const render=(r:Data,depth=0):{sql:string;binds:unknown[];complete:boolean}|null=>{
    if(depth>4) return null;
    if(r.rules) {
      const kids=(r.rules as Data[]).map(x=>render(x,depth+1));
      if(kids.some(k=>!k)) return {sql:'1',binds:[],complete:false};
      const join=(r.join||'all')==='any'?' OR ':' AND ';
      return {sql:`(${kids.map(k=>k!.sql).join(join)})`,binds:kids.flatMap(k=>k!.binds),complete:kids.every(k=>k!.complete)};
    }
    const field=String(r.field||'');
    if(field.includes('.')||!cols[field]) return {sql:'1',binds:[],complete:false};
    const col=cols[field],op=String(r.op||'');
    if(op==='empty') return {sql:`coalesce(${col},'')=''`,binds:[],complete:true};
    if(op==='present') return {sql:`coalesce(${col},'')<>''`,binds:[],complete:true};
    const value=interpolate(String(r.value??''),parent).trim();
    if(op==='contains'||op==='starts with') {
      const pattern=op==='contains'?`%${value.toLowerCase()}%`:`${value.toLowerCase()}%`;
      return {sql:`lower(coalesce(${col},'')) LIKE ?`,binds:[pattern],complete:true};
    }
    if(['equals','not equal','>','>=','<','<='].includes(op)) {
      const cmp=op==='equals'?'=':op==='not equal'?'<>':op;
      if(['>','>=','<','<='].includes(op)&&Number.isFinite(Number(value))&&/^(total|amount|overdueAmount|estimateCount|salesOrderCount|value)$/.test(field))
        return {sql:`CAST(coalesce(${col},0) AS REAL) ${cmp} ?`,binds:[Number(value)],complete:true};
      return {sql:`lower(coalesce(${col},'')) ${cmp} lower(?)`,binds:[value],complete:true};
    }
    if(op==='older days') {
      const cutoff=new Date(now.getTime()-Number(value)*86400000).toISOString();
      return {sql:`julianday(coalesce(${col},''))<=julianday(?)`,binds:[cutoff],complete:true};
    }
    if(op==='before'||op==='after') {
      return {sql:`julianday(coalesce(${col},'')) ${op==='before'?'<':'>'} julianday(?)`,binds:[value],complete:true};
    }
    return null;
  };
  const rendered=render({rules,join:node.join||'all'});
  return rendered&&rendered.complete?rendered:null;
}
export async function search(db:any,node:Step,now:Date,parent:Data={}) {
  node=resolveTypedNode(node,parent);
  const source=node.source as Source;
  check(source!=='event'&&Object.hasOwn(sources,source),'Choose a CRM search source');
  const id=node.join!=='any'&&node.rules?.find((r:Data)=>r.field==='id'&&r.op==='equals'&&!r.rules);
  const records:Data[]=[],limit=Number(node.limit||20),asc=node.sort==='oldest';
  check(Number.isInteger(limit)&&limit>=1&&limit<=50,'Search limit must be 1–50');
  let cursor:number|undefined;
  for(;;){
    const filters=[where[source]||'1'],binds:any[]=[];
    if(id) {filters.push('id=?');binds.push(interpolate(id.value,parent));}
    const pushed=pushdown(node,source,parent,now);
    if(pushed){filters.push(`(${pushed.sql})`);binds.push(...pushed.binds);}
    if(cursor!==undefined) {filters.push(`rowid ${asc?'>':'<'} ?`);binds.push(cursor);}
    const {results}=await db.prepare(`SELECT rowid pos,${select[source]} FROM ${sources[source]}
      WHERE ${filters.join(' AND ')} ORDER BY rowid ${asc?'ASC':'DESC'} LIMIT 80`).bind(...binds).all();
    const ids=[...new Set(results.map((r:Data)=>r.customerId).filter(Boolean))];
    const customers=ids.length?(await db.prepare(`SELECT ${select.customer} FROM core_customer WHERE ${where.customer}
      AND id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(ids)).all()).results:[];
    const linked=new Map(customers.map((c:Data)=>[c.id,c]));
    for(const {pos,...row} of results){
      cursor=pos;
      const data=(source==='payments'||source==='dispatch'||source==='inbox')?await project(db,source,row,now):row;
      if(!data) continue;
      if(data.customerId) data.customer=linked.get(data.customerId)??null;
      if(source==='order') {data.email=data.customer?.email;data.phone=data.customer?.phone;}
      if(!matches(node,data,now,parent)) continue;
      if(records.length===limit) return {records,count:limit,truncated:true};
      records.push(data);
    }
    if(results.length<80) return {records,count:records.length,truncated:false};
  }
}
export async function candidates(db:any,t:Step,cursor:number,limit:number) {
  const source:Source=t.source;
  if(t.mode==='business') {
    const lifecycle=t.eventType?.startsWith('task.')?t.eventType.slice(5):'';
    if(source==='work'&&taskLifecycle.includes(lifecycle)) return (await db.prepare(`SELECT l.rowid pos,e.actionId ref,l.id eventId,
      coalesce(e.actorId,'') actorId,? eventType,l.createdAt FROM core_log l
      JOIN core_action_event e ON e.rowid=CAST(substr(l.entityId,5) AS INTEGER)
      WHERE l.rowid>? AND l.domain='database' AND l.action='created' AND l.entityType='core_action_event'
      AND lower(e.eventType)=? ORDER BY l.rowid LIMIT ?`).bind(t.eventType,cursor,lifecycle,limit).all()).results;
    // task.overdue and other task-domain signals live directly in core_log.
    return (await db.prepare(`SELECT rowid pos,entityId ref,id eventId,actorId,eventType,createdAt,changesJson
      FROM core_log WHERE rowid>? AND eventType=? AND domain NOT IN ('database','api-access') ORDER BY rowid LIMIT ?`)
      .bind(cursor,t.eventType,limit).all()).results;
  }
  if(stageMove(t)) return stageMoves(db,t,cursor,limit);
  if(t.mode==='schedule') return (await db.prepare(`SELECT rowid pos,id ref FROM ${sources[source]}
    WHERE rowid>? AND ${where[source]||'1'} ORDER BY rowid LIMIT ?`).bind(cursor,limit).all()).results;
  const privateId=['lead','inbox','work'].includes(source);
  return (await db.prepare(`SELECT l.rowid pos,l.createdAt,l.id eventId,l.action,l.changesJson,${privateId?'s.id':'l.entityId'} ref
    FROM core_log l ${privateId?`LEFT JOIN ${sources[source]} s ON s.rowid=CAST(substr(l.entityId,5) AS INTEGER)`:''}
    WHERE l.entityType=? AND l.domain='database' AND l.rowid>? AND ${t.mode==='changed'?"l.action IN ('created','updated')":t.mode==='created'?"l.action='created'":"l.action='updated'"} ORDER BY l.rowid LIMIT ?`)
    .bind(sources[source],cursor,limit).all()).results;
}
