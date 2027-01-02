import { buildLiveInvoices,buildCustomerAgeing } from '../../automations/debtors-tracker/ledger';
import { kolkataDayString } from '../../shared/ist-time';
import { parseApflowInboundMessage } from '../ap-flow/pure';
import { facts } from '../ap-flow/messaging/store';
import { destination } from '../ap-flow/messaging/pure';
import { sources,context,interpolate,matches,type Source,type Step,type Data } from './engine';
import { pagedQuery,searchClause,type PageRequest } from '../../shared/paging';
import { requireInput as check } from '../ap-flow/messaging/pure';

// Static projections only. Neither a graph nor a fixture supplies SQL identifiers.
const select = {
  work:'id,title,status,priority,category,assigneeId,dueAt,createdAt,updatedAt,completedAt,entityType,entityId',
  quotation:'id,quoteNo number,status,total,currency,createdAt,issuedAt,sentAt,declinedAt,acceptedAt,clientName client,contactName contact,contactPhone phone,contactEmail email,issuedBy salesperson,region,customerId,soNumber,enquiryId',
  customer:`id,displayName client,contactPerson contact,notes,json_extract(phonesJson,'$[0]') phone,json_extract(emailsJson,'$[0]') email,status,customerType,pipelineStage,district,state,region,gstin,estimateCount,salesOrderCount,lastSalesOrderDate,createdAt,updatedAt`,
  order:'id,soNumber number,customerName client,customerId,value total,status,paidStatus,shippedStatus,invoicedStatus,region,salesperson,createdAt,updatedAt',
  enquiry:'id,enquiryNumber number,clientCompany client,contactName contact,contactPhone phone,contactEmail email,location regionName,status,rateStatus,priority,createdAt,updatedAt',
  lead:'id,leadNo number,clientCompany client,contactName contact,contactPhone phone,contactEmail email,region,status,stage,sourceName,productText,createdAt,updatedAt',
  dispatch:'id,createdAt', payments:'id,customerName client,phone,email,region,whatsappOptIn,promisedDate,masterCustomerId customerId',
  inbox:'id,rawPayload,receivedAt createdAt',
};
const where:Partial<Record<Source,string>>={customer:`COALESCE(tombstonedAt,'')=''`,enquiry:`unqualifiedAt = ''`,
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
export async function search(db:any,node:Step,now:Date,parent:Data={}):Promise<Data[]> {
  const source=node.source as Source;
  check(Object.hasOwn(sources,source),'Choose a CRM search source');
  // A linked record can be older than the general search candidate window.
  const id=node.join!=='any'&&node.rules?.find((r:Data)=>r.field==='id'&&r.op==='equals'&&!r.rules);
  const rows=id?{results:[{id:interpolate(id.value,parent)}]}:
    await db.prepare(`SELECT id FROM ${sources[source]} WHERE ${where[source]||'1'} ORDER BY rowid DESC LIMIT 100`).all();
  const out:Data[]=[];
  for(const r of rows.results){
    const data=await load(db,source,String(r.id),now);
    if(!data) continue;
    if(data.customerId) data.customer=await load(db,'customer',data.customerId,now);
    if(!matches(node,data,now,parent)) continue;
    out.push(data);
    if(out.length>=Number(node.limit||20)) break;
  }
  return out;
}
export async function candidates(db:any,t:Step,cursor:number,limit:number) {
  const source:Source=t.source;
  if(t.mode==='schedule') return (await db.prepare(`SELECT rowid pos,id ref FROM ${sources[source]}
    WHERE rowid>? AND ${where[source]||'1'} ORDER BY rowid LIMIT ?`).bind(cursor,limit).all()).results;
  const privateId=['lead','inbox','work'].includes(source);
  return (await db.prepare(`SELECT l.rowid pos,l.createdAt,l.id eventId,l.action,l.changesJson,${privateId?'s.id':'l.entityId'} ref
    FROM core_log l ${privateId?`LEFT JOIN ${sources[source]} s ON s.rowid=CAST(substr(l.entityId,5) AS INTEGER)`:''}
    WHERE l.entityType=? AND l.domain='database' AND l.rowid>? AND ${t.mode==='changed'?"l.action IN ('created','updated')":t.mode==='created'?"l.action='created'":"l.action='updated'"} ORDER BY l.rowid LIMIT ?`)
    .bind(sources[source],cursor,limit).all()).results;
}
