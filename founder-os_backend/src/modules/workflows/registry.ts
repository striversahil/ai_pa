// Static workflow registry: sources, fields, node kinds and small pure helpers.
// Kept separate from the interpreter so both stay under the file-size limit.
import { kolkataDayString } from '../../shared/ist-time';

export const sources = {
  event:'core_log',
  work:'core_action',
  quotation: 'core_quote', customer: 'core_customer', lead: 'core_lead', enquiry: 'Enquiry',
  order: 'CrmSalesOrder', dispatch: 'CrmDispatchProof', payments: 'PaymentCustomer', inbox: 'hlp_ingested_data',
};
export type Source = keyof typeof sources;
/** What a task or notification points at; a run without a record points at itself. */
export const entityType=(source:string)=>source==='input'?'hlp_workflow_run':sources[source as Source];
export type Data = Record<string, any>;
export type Step = Data & {id:string;kind:string};
export type Graph = { name:string; account:string; category?:string; note?:string; nodes:Step[]; edges:{from:string;port:string;to:string}[] };
export type Trace = {id:string;kind:string;at:string;result:string;port:string;iteration?:string;outcome?:string;input?:string;output?:string;duration?:number};
export const fields = {
  event:'id eventType entityId entityType source domain actorId createdAt',
  work:'id title status priority category assigneeId dueAt createdAt updatedAt completedAt entityType entityId',
  quotation:'id number status total currency createdAt issuedAt sentAt declinedAt acceptedAt client contact phone email salesperson region customerId soNumber enquiryId',
  customer:'id client contact phone email notes status customerType pipelineStage district state region gstin estimateCount salesOrderCount lastSalesOrderDate createdAt updatedAt',
  lead:'id number client contact phone email region status stage sourceName productText createdAt updatedAt',
  enquiry:'id number client contact phone email regionName status rateStatus priority createdAt updatedAt',
  order:'id number client customerId phone email total status paidStatus shippedStatus invoicedStatus region salesperson createdAt updatedAt',
  dispatch:'id number client contact phone total region status invoiceFile salesperson createdAt',
  payments:'id client phone email region overdueAmount invoiceCount oldestDueDate advanceReceived totalReceivable status promisedDate customerId',
  inbox:'id phone client message type createdAt',
};
export const actions = ['whatsapp','campaign','email','task','notify'];
export const kinds = ['trigger','condition','filter','router','switch','aggregate','transition','merge','sla','wait','wait_event','approval','foreach','run_workflow','stop','set_output','search','ai','update','note',...actions];
export const AI_OPS = ['classify','extract','summarize','decide','draft'];
export const UPDATE_FIELDS: Record<string,string[]> = {
  customer: ['phone','email','contactPerson','notes'],
  lead: ['contactPhone','contactEmail','contactName','clientCompany'],
};
export const ops = ['equals','not equal','contains','starts with','empty','present','>','>=','<','<=','older days','before','after'];
export function trigger(g:Graph) { return g.nodes.find(n=>n.kind==='trigger')!; }
export function outputs(g:Graph,n:Step) { return g.edges.filter(e=>e.from===n.id); }
export function portList(kind:string) {
  if(kind==='router') return ['first','second','fallback','done'];
  if(kind==='switch') return ['first','second','fallback'];
  if (kind === 'condition') return ['yes','no'];
  if (kind === 'wait_event') return ['received','timeout'];
  if (kind === 'foreach') return ['next','done'];
  if (kind === 'run_workflow' || kind === 'ai') return ['next','error'];
  if (kind === 'stop' || kind === 'note') return [];
  return ['next'];
}
/** A path may simply stop: an output with nothing after it ends there. Readers that
 * walk a graph close those outputs with a hidden End, so waits, loops and routers
 * always have a next step. An open error output stays open: that failure stops the run. */
export const PATH_END='path_end';
export function closePaths(g:Graph):Graph {
  const open=g.nodes.flatMap(n=>{
    const used=outputs(g,n).map(e=>e.port);
    return portList(n.kind).filter(p=>p!=='error'&&!used.includes(p)).map(port=>({from:n.id,port,to:PATH_END}));
  });
  return open.length?{...g,nodes:[...g.nodes,{id:PATH_END,kind:'stop',x:0,y:0}],edges:[...g.edges,...open]}:g;
}
export function fieldList(source:Source|'input') {
  if(source==='input') return ['slot','weekday'];
  const keys = fields[source].split(' ');
  if (keys.includes('customerId')) keys.push(...fields.customer.split(' ').map(k=>'customer.'+k));
  return [...keys,'slot','weekday','replied'];
}
export function nextSlot(n:Step,after:Date) {
  for (let offset=0;offset<=7;offset++) {
    const day = kolkataDayString(new Date(after.getTime()+offset*86400000));
    if (!n.days.includes(String(new Date(day).getUTCDay()))) continue;
    for (const t of n.times.split(',').map((s:string)=>s.trim()).sort()) {
      const at = new Date(`${day}T${t}:00+05:30`);
      if (at>after) return at.toISOString();
    }
  }
  throw new Error('No scheduled slot');
}
export function context(source:Source|'input',input:Data,started:string) {
  const local = new Date(Date.parse(started)+330*60000);
  const data:Data = {...input,slot:local.toISOString().slice(11,16),weekday:local.getUTCDay()};
  for (const key of fieldList(source)) if (key.startsWith('customer.')) data[key]=input.customer?.[key.slice(9)];
  return data;
}
export function chunk(items:Data[],size:number) {
  if (!(size>1)) return items;
  const out:Data[] = [];
  for (let i=0;i<items.length;i+=size) out.push(items.slice(i,i+size));
  return out;
}
