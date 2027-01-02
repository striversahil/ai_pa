import { api } from '@/api/client';
import type { Template } from './messaging';

// Mirror: modules/workflows/engine.ts. Sources, fields, operators and update allowlists come from the server registry.
export type Rule={field?:string;op?:string;value?:string;rules?:Rule[];join?:string};
export type Step=Rule & {id:string;kind:string;x:number;y:number;label?:string;source?:string;mode?:string;
  times?:string;days?:string;amount?:number;unit?:string;time?:string;template?:Template;templateId?:string;
  mapping?:Record<string,string>;subject?:string;body?:string;purpose?:string;employee?:string;
  target?:string;fields?:Record<string,string>;items?:string;batchSize?:number;limit?:number;
  timeout?:number;timeoutUnit?:string;operation?:string;prompt?:string;labels?:string;outputFields?:string;
  workflowId?:string;revision?:number;workflowRevision?:number;
  inputs?:{name:string;value:string}[];outputs?:{name:string;value:string;type?:string}[];[key:string]:unknown};
export type ListRow={id:string;revision:number;name:string;live:number;enabled:number;slot:string;completed:number;runs:number;
  ownerId:string;ownerName:string;folder:string;labels:string[];grants:Record<string,string[]>;accessVersion:number;rights:string[];classification?:string;
  archived?:boolean;manual:number;startsBy?:string|null;workflow?:string;started?:string;state:string;ref:string;due:string;stamp:string;reason:string;error:string;node:string;trace:string};
export type Graph={name:string;account:string;nodes:Step[];edges:{from:string;to:string;port:string}[]};
export type Draft={id?:string;revision?:number;graph:Graph;rights?:string[];versions?:{revision:number;publishedAt:string}[];classification?:string};
export type Library={sandbox:boolean;stages?:Record<string,string[]>;accounts?:string[];fields:Record<string,string[]>;ops:string[];employees:{id:string;name:string}[];
  root?:boolean;empty?:boolean;roles?:{key:string;label:string}[];owners?:{id:string;name:string;email:string}[];
  workflows:{id:string;name:string;revision:number;mode?:string;eventName?:string;accepts?:{name:string;label?:string;type?:string;required?:boolean}[]}[];updates:Record<string,string[]>;
  businessEvents?:Record<string,string[]>;transitions?:string[];templates?:WorkflowTemplate[];
  features?:{visualEditor?:boolean};nodeFields?:Record<string,WorkflowFieldSpec[]>;nodeOutputs?:Record<string,string[]>};
export type WorkflowFieldSpec={key:string;label:string;kind:string;capability:string;modes:('fixed'|'variable')[];
  control:string;options?:string[];required?:boolean;secret?:boolean};
export type WorkflowTemplate={key:string;name:string;description:string;category:string;graph:Graph;ask?:boolean};
export type Trace={id:string;kind:string;at:string;port:string;result:string;iteration?:string;outcome?:string;input?:string;output?:string;duration?:number};
export type AnalyticsWorkflow={id:string;name:string;source:string;runs:number;complete:number;stopped:number;needsReview:number;
  active:number;sent:number;delivered:number;read:number;failed:number;converted:number;value:number;
  nodes:{node:string;kind:string;outcome:string;n:number}[];
  sla:{tracked:number;open:number;met:number;breached:number;missedAck:number;ackMet:number;
    escalations:number;resolved:number;avgHours:number}};
export type Analytics={days:number;attributionWindowDays:number;workflows:AnalyticsWorkflow[];
  daily:{day:string;runs:number;complete:number}[]};
export type WorkflowHealth={runs:number;complete:number;failed:number;approvals:number;backlog:number;oldest:string|null;
  waiting:number;paused:number;retrying:number;stalled:number;activeWorkflows:number;
  clocks:number;breached:number;missedAck:number;dueSoon:number;lastSuccess:string|null;outstanding:number;interventions:number;
  coverage:number;unclassified:number};
export type Intervention={id:string;runId:string;taskId:string;workflow:string;revision:number;clock:string;originalOwner:string;
  assignee:string;stage:number;due:string;opened:string;updated:string;resolved:string;resolution:string;actor:string;name:string};
export type DeliveryReview={id:string;state:string;stamp:string;item:string;runId:string};
export type WorkflowFacets={total:number;archived:number;folders:{name:string;count:number;archived:number}[];
  labels:{name:string;count:number}[]};
export type WorkflowDiff={from:string;to:string;summary:{nodesAdded:number;nodesRemoved:number;nodesChanged:number;
  edgesAdded:number;edgesRemoved:number;renamed:boolean;accountChanged:boolean};
  name:{from:string;to:string}|null;account:{from:string;to:string}|null;
  nodes:{added:{id:string;kind:string;label:string}[];removed:{id:string;kind:string;label:string}[];
    changed:{id:string;kind:string;label:string;fields:{key:string;from:string;to:string}[]}[]};
  edges:{added:{from:string;to:string;port:string}[];removed:{from:string;to:string;port:string}[]}};
export type WorkflowDependencies={parents:{id:string;name:string;live:number;enabled:number;archived:boolean;scopes:string[]}[];
  children:{id:string;revision:number;node:string;name:string;missing:boolean;archived:boolean;live:number;enabled:number}[]};
export const path='/workflows';
export const getLibrary=()=>api.get<Library>(path+'?kind=library');
export const getDraft=(id:string,revision='')=>api.get<Draft>(`${path}?kind=detail&id=${encodeURIComponent(id)}&revision=${encodeURIComponent(revision)}`);
export const getAnalytics=(workflow='',days=30)=>api.get<Analytics>(`${path}?kind=analytics&workflow=${encodeURIComponent(workflow)}&days=${days}`);
export const getHealth=()=>api.get<WorkflowHealth>(path+'?kind=health');
export const getCases=(id:string)=>api.get<{name:string;sample:string}[]>(`${path}?kind=cases&id=${encodeURIComponent(id)}`);
export const getStageValues=(source:string,field:string)=>api.get<string[]>(`${path}?kind=stageValues&source=${encodeURIComponent(source)}&field=${encodeURIComponent(field)}`);
export const getFacets=()=>api.get<WorkflowFacets>(path+'?kind=folders');
export const getDiff=(id:string,from='',to='')=>api.get<WorkflowDiff>(`${path}?kind=diff&id=${encodeURIComponent(id)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
export const getDependencies=(id:string)=>api.get<WorkflowDependencies>(`${path}?kind=dependencies&id=${encodeURIComponent(id)}`);
export const command=(action:string,params:object={})=>api.post<{id:string;revision:number;trace:Trace[];runId?:string;started?:number;valid?:boolean;errors?:string[]}>(path,{action,...params});
export const getRun=(id:string)=>api.get<{rows:ListRow[]}>(`${path}?kind=runs&run=${encodeURIComponent(id)}`).then(page=>page.rows[0] as ListRow|undefined);
export const CLASSIFICATIONS=['general-automation','task-automation','sla-policy','escalation-policy','notification-policy','event-resolution','sub-workflow'];
export const labels:Record<string,string>={trigger:'Start',condition:'If / else',filter:'Filter records',wait:'Wait',wait_event:'Wait until condition',
  merge:'Merge',sla:'Task SLA',router:'Router',switch:'Switch',aggregate:'Group & total',
  approval:'Approval',foreach:'For each item',run_workflow:'Run workflow',send_event:'Send custom event',set_output:'Set output',transition:'Change task status',
  search:'Find CRM records',ai:'AI step',update:'Fill CRM field',
  whatsapp:'WhatsApp template',campaign:'WhatsApp campaign',email:'Send email',task:'Create task',notify:'Notify employee',
  stop:'End',note:'Sticky note'};
export const ports=(kind:string)=>kind==='router'?['first','second','fallback','done']:kind==='switch'?['first','second','fallback']:kind==='condition'?['yes','no']:kind==='wait_event'?['received','timeout']:
  kind==='foreach'?['next','done']:kind==='run_workflow'||kind==='ai'?['next','error']:
  ['stop','note'].includes(kind)?[]:['next'];
export function makeStep(kind:string,id:string,x:number,y:number):Step {
  const config:Record<string,object>={
    merge:{mode:'branch',field:'id'},
    aggregate:{items:'records'},
    router:{rules:[rule('status','equals','sent'),rule('total','>=','100000')]},
    switch:{rules:[rule('status','equals','sent'),rule('status','equals','accepted')]},
    sla:{minutes:0,before:30,after:15,reminder:'Due soon: {{title}} at {{dueAt}}',breach:'Overdue: {{title}}',escalation:'Escalation: {{title}} · {{assigneeId}}',clock:'continuous',open:'09:00',close:'18:00',ackMinutes:0,ackBody:'Not acknowledged: {{title}}',headAfter:0,head:'Head escalation: {{title}}',pauseBlocked:false,resetAssignment:false,reopen:false},
    trigger:{source:'quotation',mode:'created',days:'123456',times:'10:00',cap:2,field:'status'},
    condition:{rules:[rule('status','equals','sent')]},filter:{items:'records',rules:[rule('status','equals','sent')]},wait:{amount:3,unit:'days'},
    wait_event:{rules:[rule('status','equals','accepted')],timeout:2,timeoutUnit:'days',join:'all'},
    foreach:{items:'records',batchSize:1},search:{source:'customer',rules:[rule('phone','empty')],limit:20,join:'all'},
    update:{target:'customer',fields:{phone:'{{phone}}'}},transition:{to:'DONE',body:''},ai:{operation:'classify',prompt:'',labels:'',outputFields:''},
    run_workflow:{workflowId:'',revision:0,inputs:[]},send_event:{eventName:'',inputs:[]},set_output:{outputs:[{name:'result',value:''}]},approval:{body:''},
    whatsapp:{purpose:'followup'},campaign:{purpose:'marketing'},task:{hours:24},email:{subject:'',body:''},notify:{body:''},
    stop:{},note:{body:''},
  };
  return {kind,id,x,y,...config[kind]};
}
const rule=(field:string,op:string,value='')=>({field,op,value});
/** Fill every unaddressed notification in a starter without touching the original. */
export const withRecipient=(graph:Graph,to:Partial<Step>):Graph=>({...graph,
  nodes:graph.nodes.map(n=>n.kind==='notify'&&n.recipient==='explicit'&&!n.employee?{...n,...to}:n)});
export function templateLibrary(account=''):WorkflowTemplate[] {
  const chain=(name:string,category:string,description:string,trigger:object,steps:[string,Record<string,unknown>?][]):WorkflowTemplate=>{
    const nodes:Step[]=[{...makeStep('trigger','start',0,0),...trigger},...steps.map(([k,c],i)=>({...makeStep(k,'n'+i,(i+1)*250,0),...c})),makeStep('stop','end',(steps.length+1)*250,0)];
    return {key:name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''),name,category,description,
      ...(nodes.some(n=>n.recipient==='explicit')?{ask:true}:{}),
      graph:{name,account,nodes,edges:nodes.slice(1).map((n,i)=>({from:nodes[i].id,to:n.id,port:'next'}))}};
  };
  const slaPolicy={id:'sla',kind:'sla',minutes:0,before:30,after:15,reminder:'Due soon: {{title}} at {{dueAt}}',
    breach:'Overdue: {{title}}',escalation:'Escalation: {{title}} · {{assigneeId}}',clock:'continuous',open:'09:00',close:'18:00',
    ackMinutes:0,ackBody:'Not acknowledged: {{title}}',headAfter:0,head:'Head escalation: {{title}}',pauseBlocked:false,resetAssignment:false,reopen:false};
  const sla=(name:string,description:string,patch:Record<string,unknown>={},trigger:Record<string,unknown>={})=>
    chain(name,'sla',description,{source:'work',mode:'created',once:true,rules:[rule('dueAt','present')],...trigger},
      [['sla',{...slaPolicy,...patch}]]);
  return [
    sla('Basic task deadline','Remind before a task is due, record the breach and notify the assignee.'),
    sla('Acknowledgement SLA','Require the assignee to acknowledge responsibility within the configured window.',{ackMinutes:15,ackBody:'Acknowledge this task: {{title}}'}),
    sla('Completion SLA','Give the assignee a completion window and escalate when the deadline passes.',{minutes:240,after:15}),
    sla('High-priority task','Shorter reminder and faster management intervention for urgent work.',{before:5,after:5,headAfter:30}),
    chain('Quotation follow-up','sales','Follow up sent quotations and flag missed ownership.',{source:'quotation',mode:'business',eventType:'quote.sent'},[
      ['wait',{label:'Follow-up window',amount:3,unit:'days'}],['notify',{label:'Notify salesperson',recipient:'salesperson',body:'Follow up quotation {{number}} for {{client}}'}]]),
    chain('Procurement sourcing','procurement','Ensure sourcing requests receive rates before the response window closes.',{source:'enquiry',mode:'business',eventType:'enquiry.sent_for_rates'},[
      ['notify',{label:'Request rates',recipient:'explicit',employee:'',body:'Collect rates for enquiry {{number}} — {{client}}'}]]),
    chain('Customer response','sales','Acknowledge and respond to new customer activity promptly.',{source:'customer',mode:'created'},[
      ['notify',{label:'Respond to customer',recipient:'explicit',employee:'',body:'Respond to customer {{client}}'}]]),
    chain('Dispatch commitment','sla','Monitor committed dispatch dates and escalate delays.',{source:'order',mode:'business',eventType:'order.scheduled',once:true,rules:[rule('id','present')]},[
      ['wait',{label:'Dispatch window',amount:1,unit:'days'}],['notify',{label:'Notify dispatch owner',recipient:'explicit',employee:'',body:'Dispatch commitment due: {{number}} · {{client}}'}]]),
    chain('Approval pending','notification','Escalate approvals that remain unanswered.',{source:'work',mode:'business',eventType:'task.opened'},[
      ['wait',{label:'Approval window',amount:1,unit:'days'}],['notify',{label:'Escalate approval',recipient:'manager',body:'Approval pending for {{title}}'}]]),
    chain('Overdue payment follow-up','sales','Create a collection responsibility when a balance becomes overdue.',{source:'payments',mode:'schedule',times:'10:00',days:'1',onlyDue:true},[
      ['notify',{label:'Collection follow-up',recipient:'explicit',employee:'',body:'Payment overdue for {{client}} · {{overdueAmount}}'}]]),
    chain('Inactive task','notification','Detect tasks with no movement and prompt the responsible owner.',{source:'work',mode:'schedule',times:'10:00',days:'1'},[
      ['notify',{label:'Prompt owner',recipient:'assignee',body:'Task needs progress: {{title}}'}]]),
    chain('Department queue','notification','Escalate unclaimed work in a department queue.',{source:'work',mode:'business',eventType:'task.overdue'},[
      ['notify',{label:'Escalate queue item',recipient:'manager',body:'Unclaimed or overdue task: {{title}}'}]]),
    chain('Daily overdue digest','notification','Consolidate overdue responsibilities in one daily digest.',{source:'work',mode:'schedule',times:'09:00',days:'12345'},[
      ['notify',{label:'Daily digest',recipient:'manager',body:'Overdue task digest: {{title}}'}]]),
  ];
}

export function starters(account:string):Graph[] {
  function chain(name:string,trigger:object,...steps:[string,Record<string,unknown>?][]):Graph {
    const nodes=[{...makeStep('trigger','start',0,0),...trigger},...steps.map(([k,c],i)=>({...makeStep(k,'n'+i,(i+1)*250,0),...c})),makeStep('stop','end',(steps.length+1)*250,0)];
    return {name,account,nodes,edges:nodes.slice(1).map((n,i)=>({from:nodes[i].id,to:n.id,port:'next'}))};
  }
  const sent={mode:'changed',field:'status',includeCreated:true,rules:[rule('status','equals','sent')],once:true,stopReply:true};
  const payment=chain('Overdue · three balance bands',{source:'payments',mode:'schedule',times:'10:00,16:00',days:'0123456',onlyDue:true},
    ['condition',{rules:[rule('overdueAmount','<','80000')]}],['whatsapp',{label:'Under ₹80k · both slots',purpose:'payment'}]);
  payment.edges[1].port='yes';
  payment.nodes.push({...makeStep('condition','morning',500,170),rules:[rule('slot','equals','10:00')]},
    {...makeStep('condition','high',750,170),rules:[rule('overdueAmount','>=','100000')]},
    {...makeStep('whatsapp','premium',1000,120),label:'₹1 lakh and above',purpose:'payment'},
    {...makeStep('whatsapp','standard',1000,290),label:'₹80k to ₹1 lakh',purpose:'payment'},makeStep('stop','done',1250,200));
  for(const [from,port,to] of [['n0','no','morning'],['morning','no','end'],['morning','yes','high'],['high','yes','premium'],['high','no','standard'],['standard','next','done'],['premium','next','done']]) payment.edges.push({from,port,to});
  const backfill:Graph={name:'Email each open quotation',account,
    nodes:[
      {...makeStep('trigger','start',0,0),source:'customer',mode:'schedule',times:'10:00',days:'123456',cap:3},
      {...makeStep('search','find',250,0),source:'quotation',rules:[rule('customerId','equals','{{id}}'),rule('status','equals','sent')],limit:25,join:'all'},
      {...makeStep('foreach','each',500,0),items:'records',batchSize:1},
      {...makeStep('email','mail',750,-100),toField:'item.email',subject:'Quotation {{item.number}}',body:'Hello {{item.client}}, following up on quotation {{item.number}}.',purpose:'marketing'},
      makeStep('stop','bodyEnd',1000,-100),
      makeStep('stop','doneEnd',750,150),
    ],
    edges:[{from:'start',port:'next',to:'find'},{from:'find',port:'next',to:'each'},{from:'each',port:'next',to:'mail'},
      {from:'each',port:'done',to:'doneEnd'},{from:'mail',port:'next',to:'bodyEnd'}]};
  return [chain('New workflow',{}),chain('Quotation delivery',sent,['wait',{amount:3,unit:'minutes'}],['whatsapp',{purpose:'quotation'}]),
    chain('Quote follow-up',sent,['wait',{anchor:'createdAt'}],['campaign',{label:'Day 3 follow-up'}]),
    chain('Dispatch invoice',{source:'dispatch'},['whatsapp',{purpose:'dispatch'}]),
    chain('Collect missing phone numbers',{source:'customer',mode:'schedule',days:'1',once:true,rules:[rule('phone','empty'),rule('email','present')]},['email',{subject:'Update your contact details',body:'Hello {{client}}, please reply with your preferred phone number.'}]),
    payment,chain('High-value declines',{...sent,rules:[rule('status','equals','declined'),rule('total','>=','100000')]},['wait',{amount:7}],['campaign',{label:'Recovery'}]),
    chain('Accepted quotation handoff',{...sent,stopReply:false,rules:[rule('status','equals','accepted')]},['task',{body:'Confirm order {{soNumber}} for {{client}}'}]),
    chain('Rates received',{source:'enquiry',mode:'changed',field:'rateStatus',rules:[rule('rateStatus','equals','rates_received')]},['notify',{body:'Prepare quotation for {{client}}'}]),
    backfill,
    chain('Quotation → customer task',{mode:'manual'},
      ['search',{label:'Customer',source:'customer',rules:[rule('id','equals','{{customerId}}')],limit:1}],
      ['task',{body:'Follow up {{nodes.n0.records.0.client}} · {{number}}'}]),
    chain('Task SLA · remind and escalate',{source:'work',mode:'created',once:true,rules:[rule('dueAt','present')]},['sla'])];
}
