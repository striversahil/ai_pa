// Data-only graph. Both the simulator and the scheduled runner walk this interpreter.
import { requireInput as check } from '../ap-flow/messaging/pure';
import { kolkataDayString } from '../../shared/ist-time';

export const sources = {
  quotation: 'core_quote', customer: 'core_customer', lead: 'core_lead', enquiry: 'Enquiry',
  order: 'CrmSalesOrder', dispatch: 'CrmDispatchProof', payments: 'PaymentCustomer', inbox: 'hlp_ingested_data',
};
export type Source = keyof typeof sources;
export type Data = Record<string, any>;
export type Step = Data & {id:string;kind:string};
export type Graph = { name:string; account:string; nodes:Step[]; edges:{from:string;port:string;to:string}[] };
export type Trace = {id:string;kind:string;at:string;result:string;port:string};
export const fields = {
  quotation:'id number status total currency createdAt issuedAt sentAt declinedAt acceptedAt client contact phone email salesperson region customerId soNumber enquiryId',
  customer:'id client contact phone email status customerType pipelineStage district state region gstin estimateCount salesOrderCount lastSalesOrderDate createdAt updatedAt',
  lead:'id number client contact phone email region status stage sourceName productText createdAt updatedAt',
  enquiry:'id number client contact phone email regionName status rateStatus priority createdAt updatedAt',
  order:'id number client customerId phone email total status paidStatus shippedStatus invoicedStatus region salesperson createdAt updatedAt',
  dispatch:'id number client contact phone total region status invoiceFile salesperson createdAt',
  payments:'id client phone email region overdueAmount invoiceCount oldestDueDate advanceReceived totalReceivable status promisedDate customerId',
  inbox:'id phone client message type createdAt',
};
export const actions = ['whatsapp','campaign','email','task','notify'];
export const ops = ['equals','not equal','contains','starts with','empty','present','>','>=','<','<=','older days','before','after'];
export function trigger(g:Graph) { return g.nodes.find(n=>n.kind==='trigger')!; }
export function outputs(g:Graph,n:Step) { return g.edges.filter(e=>e.from===n.id); }
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const validId = (s:string)=>typeof s==='string' && /^[a-z0-9_-]{1,80}$/i.test(s);
export function validate(g:Graph,strict=true) {
  check(g && typeof g.name==='string' && g.name.trim() && g.name.length<=120 && JSON.stringify(g).length<75000,'Name your workflow (max 120 characters; graph under 75 KB)');
  check(Array.isArray(g.nodes) && g.nodes.length<=60 && Array.isArray(g.edges) && g.edges.length<=100,'Invalid graph size');
  const start=trigger(g);
  check(start && g.nodes.filter(n=>n.kind==='trigger').length===1 && Object.hasOwn(sources,start.source),'Choose one CRM trigger');
  const ids=new Set(g.nodes.map(n=>n.id));
  check(ids.size===g.nodes.length && g.nodes.every(n=>validId(n.id) && Number.isFinite(n.x) && Number.isFinite(n.y)),'Invalid or duplicate node');
  const allowed=fieldList(start.source);
  for(const e of g.edges) check(ids.has(e.from)&&ids.has(e.to)&&e.to!==start.id,'Broken connection');
  check(g.nodes.every(n=>['trigger','condition','wait','approval','stop','note',...actions].includes(n.kind) && (!n.rules||Array.isArray(n.rules))),'Unsupported node or conditions');
  if(!strict) return;
  check(['created','updated','changed','schedule','manual'].includes(start.mode),'Select a trigger');
  if(start.mode==='changed') check(allowed.includes(start.field) && !start.field.includes('.') && start.source!=='payments','Choose a stored field');
  if(start.source==='payments') check(['schedule','manual'].includes(start.mode),'Use a schedule for computed balances');
  if(start.mode==='schedule') {
    check(typeof start.times==='string' && start.times.split(',').every((s:string)=>time.test(s.trim())),'Use comma-separated HH:mm slots');
    check(/^[0-6]+$/.test(start.days),'Choose weekdays');
  }
  function validateRules(rules:Data[],depth=0) {
    check(depth<5 && Array.isArray(rules)&&rules.length && rules.length<=12,'Add a condition');
    for(const r of rules) {
      if(r.rules) validateRules(r.rules,depth+1);
      else {
        check(allowed.includes(r.field)&&ops.includes(r.op),'Choose a field and operator');
        if(!['empty','present'].includes(r.op)) check(String(r.value??'').trim(),'Enter a comparison value');
      }
    }
  }
  const visited=new Set<string>(),stack=new Set<string>();
  function visit(id:string) {
    check(!stack.has(id),'Use recurring time slots instead of circular connections');
    if(visited.has(id)) return;
    visited.add(id); stack.add(id);
    const n=g.nodes.find(v=>v.id===id)!;
    check(['trigger','condition','wait','approval','stop',...actions].includes(n.kind),'Unknown node');
    if(n.rules?.length || n.kind==='condition') validateRules(n.rules);
    if(n.kind==='wait') check(Number.isInteger(n.amount)&&n.amount>=0 && n.amount<=3650 && ['minutes','hours','days','business days'].includes(n.unit) && (!n.time||time.test(n.time)) && (!n.anchor||allowed.includes(n.anchor)),'Invalid delay');
    if(['email','task','notify'].includes(n.kind)) check(typeof n.body==='string'&&n.body.trim(),'Enter action text');
    if(n.kind==='email') check(n.subject?.trim(),'Enter a subject');
    if(['whatsapp','campaign'].includes(n.kind)) check(['quotation','followup','dispatch','payment','marketing'].includes(n.purpose),'Choose consent purpose');
    const edges=outputs(g,n),ports=n.kind==='condition'?['yes','no']:n.kind==='stop'?[]:['next'];
    check(edges.length===ports.length && ports.every(p=>edges.some(e=>e.port===p)),`Connect every output of ${n.label||n.kind}`);
    for(const e of edges) visit(e.to);
    stack.delete(id);
  }
  visit(start.id);
  check(g.nodes.every(n=>visited.has(n.id)||n.kind==='note'),'Connect or remove unused nodes');
}
export function fieldList(source:Source) {
  const keys=fields[source].split(' ');
  if(keys.includes('customerId')) keys.push(...fields.customer.split(' ').map(k=>'customer.'+k));
  return [...keys,'slot','weekday','replied'];
}
export function nextSlot(n:Step,after:Date) {
  for(let offset=0;offset<=7;offset++) {
    const day=kolkataDayString(new Date(after.getTime()+offset*86400000));
    if(!n.days.includes(String(new Date(day).getUTCDay()))) continue;
    for(const t of n.times.split(',').map((s:string)=>s.trim()).sort()) {
      const at=new Date(`${day}T${t}:00+05:30`);
      if(at>after) return at.toISOString();
    }
  }
  throw new Error('No scheduled slot');
}
export function context(source:Source,input:Data,started:string) {
  const local=new Date(Date.parse(started)+330*60000);
  const data:Data={...input,slot:local.toISOString().slice(11,16),weekday:local.getUTCDay()};
  for(const key of fieldList(source)) if(key.startsWith('customer.')) data[key]=input.customer?.[key.slice(9)];
  return data;
}
export function matches(n:Data,data:Data,now:Date):boolean {
  if(!n.rules?.length) return true;
  const test=(r:Data):boolean=>{
    if(r.rules) return matches(r,data,now);
    const a=String(data[r.field]??'').trim().toLowerCase(),b=String(r.value??'').trim().toLowerCase();
    if(r.op==='empty') return !a;
    if(!a) return false;
    switch(r.op){
      case 'present':return true;
      case 'equals':return a===b;
      case 'not equal':return a!==b;
      case 'contains':return a.includes(b);
      case 'starts with':return a.startsWith(b);
      case '>':return +a>+b;
      case '>=':return +a>=+b;
      case '<':return +a<+b;
      case '<=':return +a<=+b;
      case 'older days':return now.getTime()-Date.parse(a)>=Number(b)*86400000;
      case 'before':return Date.parse(a)<Date.parse(b);
      case 'after':return Date.parse(a)>Date.parse(b);
      default:return false;
    }
  };
  return n.join==='any'?n.rules.some(test):n.rules.every(test);
}
export function interpolate(text:string,data:Data) {
  return String(text||'').replace(/{{\s*([\w.]+)\s*}}/g,(_,k)=>{
    check(Object.hasOwn(data,k)&&String(data[k]??'').trim(),`Missing ${k}`);
    return String(data[k]);
  });
}
export function decide(g:Graph,n:Step,data:Data,now:Date) {
  const yes=matches(n,data,now);
  const port=n.kind==='condition'?(yes?'yes':'no'):'next';
  const next=outputs(g,n).find(e=>e.port===port)?.to;
  let due=now;
  if(n.kind==='wait') {
    const base=n.anchor?new Date(data[n.anchor]||''):now;
    check(Number.isFinite(base.getTime()),'Missing delay date');
    due=new Date(base.getTime()+n.amount*(n.unit==='minutes'?60000:n.unit==='hours'?3600000:n.unit==='days'?86400000:0));
    if(n.unit==='business days') for(let i=0;i<n.amount;) {
      due=new Date(due.getTime()+86400000);
      if(![0,6].includes(new Date(kolkataDayString(due)).getUTCDay())) i++;
    }
    if(n.time) due=new Date(`${kolkataDayString(due)}T${n.time}:00+05:30`);
    if(due<now) due=now;
  }
  const result=n.kind==='wait'?`Resume ${due.toISOString()}`:n.kind==='condition'?port:n.kind;
  return {next,due,step:{id:n.id,kind:n.kind,at:now.toISOString(),result,port}};
}
export function eligible(t:Step,data:Data,now:Date) {
  return matches(t,data,now) && !(t.stopReply && data.replied) && !(t.onlyDue && t.source==='payments' && !(Number(data.overdueAmount)>0));
}
export function simulate(g:Graph,sample:Data) {
  validate(g);
  const t=trigger(g),trace:Trace[]=[];
  let now=new Date(sample.now||Date.now()),n:Step|undefined=t;
  const start=now.toISOString();
  const raw={...(sample[t.source]||sample)};
  if(sample.customer) raw.customer=sample.customer;
  let data=context(t.source,raw,start);
  while(n) {
    if(!eligible(t,data,now)) {
      trace.push({id:n.id,kind:n.kind,at:now.toISOString(),result:'Exit condition met',port:''});break;
    }
    const decision:ReturnType<typeof decide>=decide(g,n,data,now);
    const {next,due,step}=decision;
    if(actions.includes(n.kind)) {
      try {
        const values={...data};
        for(const key of n.template?.variables||[]) {
          const field=String(n.mapping?.[key]||'');
          values[key]=field.startsWith('fixed:')?field.slice(6):data[field];
        }
        const content=interpolate(n.template?.body_text||n.body||n.templateId||'Choose template',values);
        const missing=n.kind==='email'&&!data.email?'email':['campaign','whatsapp'].includes(n.kind)&&!data.phone?'phone':'';
        step.result=`${missing?'Would hold · missing '+missing:'Preview'} · ${n.kind}: ${interpolate(n.subject||'',data)} ${content}`;
      }
      catch(e:any){ step.result=e.message;trace.push(step);break; }
    }
    trace.push(step); now=due;
    if(n.kind==='wait') data=context(t.source,{...data,...sample.changes?.[n.id]},start);
    n=g.nodes.find(x=>x.id===next);
  }
  return {trace,sends:0};
}
