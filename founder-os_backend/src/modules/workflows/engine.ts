// Data-only graph. Both the simulator and the scheduled runner walk this interpreter.
import { requireInput as check } from '../ap-flow/messaging/pure';
import { kolkataDayString } from '../../shared/ist-time';
import { labelsOf,outputNames } from './model-output';
export { aiOptions,flattenAi,validateAiResult } from './model-output';
export { simulate,simulation } from './simulate';
export type { RunEvent } from './simulate';
import { validateExtra } from './steps';
import { checkEvent,transitions } from './events';
import { EVENT_NAME,recordFree,STARTED_ELSEWHERE,validateInputs } from './inputs';
import { validateSchedule } from './schedule';
import { validateStageMove } from './stage-moves';
import { getPath,interpolate,validateReferences,type Loop } from './expressions';
import { isExpressionValue,resolveTypedNode } from './typed-values';
export { getPath,interpolate,resolveExpression } from './expressions';
import { sources,fields,kinds,AI_OPS,UPDATE_FIELDS,ops,trigger,outputs,portList,fieldList,chunk,PATH_END,type Data,type Step,type Graph } from './registry';
export { sources,fields,actions,kinds,AI_OPS,UPDATE_FIELDS,ops,trigger,outputs,portList,fieldList,nextSlot,context,chunk,entityType,closePaths,PATH_END } from './registry';
export type { Source,Data,Step,Graph,Trace } from './registry';

const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const validId = (s:string)=>typeof s==='string' && /^[a-z0-9_-]{1,80}$/i.test(s);
const variableField = /^(item|index|records|output|child|ai|input|nodes)(\.|$)/;
export function validate(g:Graph,strict=true) {
  check(g && typeof g.name==='string' && g.name.trim() && g.name.length<=120 && JSON.stringify(g).length<90000,'Name your workflow (max 120 characters; graph under 90 KB)');
  check(Array.isArray(g.nodes) && g.nodes.length<=80 && Array.isArray(g.edges) && g.edges.length<=140,'Invalid graph size');
  const start = trigger(g);
  check(start && g.nodes.filter(n=>n.kind==='trigger').length===1 && (recordFree(start)||Object.hasOwn(sources,start.source)),'Choose one CRM trigger');
  const ids = new Set(g.nodes.map(n=>n.id));
  check(ids.size===g.nodes.length && g.nodes.every(n=>validId(n.id) && n.id!==PATH_END && Number.isFinite(n.x) && Number.isFinite(n.y)),'Invalid or duplicate node');
  for (const e of g.edges) check(ids.has(e.from)&&ids.has(e.to)&&e.to!==start.id,'Broken connection');
  const base = fieldList(start.source);
  const allKnown = new Set(Object.values(fields).flatMap(s=>s.split(' ')));
  const allowed = (f:string,node?:Step) => {
    if (node?.kind==='search') return fieldList(node.source).includes(f);
    return base.includes(f) || variableField.test(String(f||''));
  };
  const allowedPath = (f:string) => base.includes(f) || variableField.test(String(f||'')) || f==='records';
  check(g.nodes.every(n=>kinds.includes(n.kind) && (!n.rules||Array.isArray(n.rules))),'Unsupported node or conditions');
  if (!strict) return;
  checkEvent(start);
  validateInputs(start);
  check(['created','updated','changed','schedule','manual','business','handover',...STARTED_ELSEWHERE].includes(start.mode),'Select a trigger');
  if (start.mode==='changed') check(base.includes(start.field) && !start.field.includes('.') && start.source!=='payments','Choose a stored field');
  if (start.source==='payments') check(['schedule','manual'].includes(start.mode),'Use a schedule for computed balances');
  if (start.mode==='schedule') validateSchedule(start);
  validateStageMove(start);
  function validateRules(rules:Data[],fieldsFor:(f:string)=>boolean,depth=0) {
    check(depth<5 && Array.isArray(rules)&&rules.length && rules.length<=12,'Add a condition');
    for (const r of rules) {
      if (r.rules) validateRules(r.rules,fieldsFor,depth+1);
      else {
        check(fieldsFor(r.field)&&ops.includes(r.op),'Choose a field and operator');
        if (!['empty','present'].includes(r.op)) check(String(r.value??'').trim(),'Enter a comparison value');
      }
    }
  }
  const visited = new Set<string>(), stack = new Set<string>();
  function visit(id:string) {
    check(!stack.has(id),'Use recurring time slots instead of circular connections');
    if (visited.has(id)) return;
    visited.add(id); stack.add(id);
    const n = g.nodes.find(v=>v.id===id)!;
    validateExtra(n,start.source);
    if(n.kind==='transition') {
      check(transitions.includes(n.to),'Choose a valid task status');
      check(start.source==='work'||!!n.taskId,'Transition needs a task trigger or a task ID mapping');
      if(start.source==='work'&&!n.taskId) check(['manual','created','business'].includes(start.mode),'Transition needs a manual, new, business or overdue task');
    }
    if(start.source==='work') check(n.kind!=='task','Task triggers cannot create more tasks');
    if (n.rules?.length || ['condition','filter','router','switch'].includes(n.kind)) validateRules(n.rules||[],f=>allowed(f,n)||(n.kind==='filter'&&allKnown.has(f)));
    if(['router','switch'].includes(n.kind)) check(n.rules.length===2,'Set exactly two route conditions');
    if(n.kind==='aggregate') check(typeof n.items==='string'&&allowedPath(n.items),'Choose an array to aggregate');
    if(n.kind==='filter') check(typeof n.items==='string'&&allowedPath(n.items),'Choose an array to filter');
    if (n.kind==='wait_event') {
      validateRules(n.rules||[],f=>allowed(f,n));
      check((isExpressionValue(n.timeout)||(Number.isInteger(n.timeout)&&n.timeout>=1&&n.timeout<=3650))&&['minutes','hours','days'].includes(n.timeoutUnit),'Invalid wait timeout');
    }
    if (n.kind==='wait') check((isExpressionValue(n.amount)||(Number.isInteger(n.amount)&&n.amount>=0&&n.amount<=3650)) && ['minutes','hours','days','business days'].includes(n.unit) && (!n.time||time.test(n.time)) && (!n.anchor||allowed(n.anchor)),'Invalid delay');
    if (n.kind==='foreach') {
      check(typeof n.items==='string'&&allowedPath(n.items),'Choose an array source for each item');
      check(!n.batchSize || isExpressionValue(n.batchSize) || (Number.isInteger(n.batchSize)&&n.batchSize>=1&&n.batchSize<=50),'Batch size must be 1–50');
      check(!n.maxItems || isExpressionValue(n.maxItems) || (Number.isInteger(n.maxItems)&&n.maxItems>=1&&n.maxItems<=1000),'Item limit must be 1–1000');
      check(!n.errorPolicy || ['stop','continue'].includes(n.errorPolicy),'Choose how failed items are handled');
      if(n.skipRules!==undefined) {
        check(Array.isArray(n.skipRules),'Invalid skip conditions');
        if(n.skipRules.length) {
          validateRules(n.skipRules,f=>allowed(f,n));
          check(['all','any'].includes(n.skipJoin||'all'),'Choose skip condition logic');
        }
      }
    }
    if (n.kind==='update') {
      check(Object.hasOwn(UPDATE_FIELDS,n.target),'Choose an allowed CRM target');
      const entries = Object.entries(n.fields||{});
      check(entries.length>0 && entries.every(([k,v])=>UPDATE_FIELDS[n.target].includes(k)&&typeof v==='string'&&v.trim()),'Only allow-listed fields can be filled');
    }
    if (n.kind==='search') {
      check(n.source!=='event'&&Object.hasOwn(sources,n.source),'Choose a search source');
      check((isExpressionValue(n.limit)||(Number.isInteger(n.limit)&&n.limit>=1&&n.limit<=50)),'Search limit must be 1–50');
      check(!n.filters || Array.isArray(n.filters),'Invalid search filters');
    }
    if (n.kind==='ai') {
      check(AI_OPS.includes(n.operation),'Choose an AI operation');
      check(typeof n.prompt==='string'&&n.prompt.trim()&&n.prompt.length<=8000,'Add AI instructions');
      if (n.operation==='classify'||n.operation==='decide') check(labelsOf(n).length>=2&&labelsOf(n).length<=20,'Provide 2–20 labels');
      if (n.operation==='extract') check(outputNames(n).length>=1&&outputNames(n).every(x=>/^[a-zA-Z][\w]{0,40}$/.test(x)),'Provide output field names');
    }
    if (n.kind==='run_workflow') {
      check(typeof n.workflowId==='string'&&validId(n.workflowId),'Choose a published workflow');
      check(Number.isInteger(n.revision)&&n.revision>=1,'Pin a published version');
    }
    if (n.kind==='send_event') {
      check(EVENT_NAME.test(String(n.eventName||'')),'Name the event to send, such as order.paid');
      check(start.mode!=='custom'||start.eventName!==n.eventName,'A workflow cannot send the event that starts it');
    }
    if (['run_workflow','send_event'].includes(n.kind)) {
      check(n.inputs===undefined || (Array.isArray(n.inputs)&&n.inputs.length<=20&&n.inputs.every((i:Data)=>i&&/^[a-zA-Z][\w]{0,40}$/.test(String(i.name||''))&&typeof i.value==='string')),'Give every value a name, using letters, numbers and _');
    }
    if (n.kind==='set_output') check(Array.isArray(n.outputs)&&n.outputs.length>=1&&n.outputs.length<=20&&n.outputs.every((o:Data)=>o&&/^[a-zA-Z][\w]{0,40}$/.test(o.name)&&typeof o.value==='string'),'Add named output values');
    if (n.kind==='approval') check(typeof n.body==='string'&&n.body.trim(),'Describe the approval request');
    if (['email','task','notify'].includes(n.kind)) check(typeof n.body==='string'&&n.body.trim(),'Enter action text');
    if (n.kind==='email') check(n.subject?.trim(),'Enter a subject');
    if (n.kind==='notify' && n.title!==undefined) check(typeof n.title==='string'&&n.title.length<=200,'Notification title is too long');
    if (n.kind==='task') {
      if (n.category!==undefined) check(typeof n.category==='string'&&n.category.length<=60,'Task category is too long');
      if (n.priority) check(['LOW','MEDIUM','HIGH','URGENT'].includes(String(n.priority).toUpperCase()),'Choose a valid task priority');
    }
    if (n.toField!==undefined) check(typeof n.toField==='string','Recipient field must be text');
    if (n.phoneField!==undefined) check(typeof n.phoneField==='string','Phone field must be text');
    if (['task','notify','sla'].includes(n.kind) && n.recipient!==undefined) check(['explicit','field','assignee','actor','salesperson','manager','head','owner','recordOwner','taskAssignee','department','departmentHead','role','team','region','management'].includes(String(n.recipient)),'Choose a valid recipient strategy');
    if (n.kind==='email' || ['whatsapp','campaign'].includes(n.kind)) {
      if (['whatsapp','campaign'].includes(n.kind)) check(['quotation','followup','dispatch','payment','marketing'].includes(n.purpose),'Choose consent purpose');
    }
    const ports = portList(n.kind), edges = outputs(g,n);
    check(edges.every((e,i)=>ports.includes(e.port)&&edges.findIndex(o=>o.port===e.port)===i),`Connect each output of ${n.label||n.kind} only once`);
    check(n.kind!=='foreach'||edges.some(e=>e.port==='next'),`Add a step inside ${n.label||'For each item'}`);
    for (const e of edges) visit(e.to);
    stack.delete(id);
  }
  visit(start.id);
  check(g.nodes.every(n=>visited.has(n.id)||n.kind==='note'),'Connect or remove unused nodes');
  for(const n of g.nodes) if(n.kind!=='note') validateReferences(g,n);
}
export function matches(n:Data,data:Data,now:Date,bindings=data):boolean {
  if (!n.rules?.length) return true;
  const test = (r:Data):boolean => {
    if (r.rules) return matches(r,data,now,bindings);
    const a = String(getPath(data,r.field)??'').trim().toLowerCase();
    if (r.op==='empty') return !a;
    if (!a) return false;
    if (r.op==='present') return true;
    const b = interpolate(r.value,bindings).trim().toLowerCase();
    switch (r.op) {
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
export function decide(g:Graph,n:Step,data:Data,now:Date) {
  n=resolveTypedNode(n,data);const yes = matches(n,data,now);
  const port = n.kind==='condition'?(yes?'yes':'no'):'next';
  const next = outputs(g,n).find(e=>e.port===port)?.to;
  let due = now;
  if (n.kind==='wait') {
    const base = n.anchor?new Date(getPath(data,n.anchor)||''):now;
    check(Number.isFinite(base.getTime()),'Missing delay date');
    due = new Date(base.getTime()+n.amount*(n.unit==='minutes'?60000:n.unit==='hours'?3600000:n.unit==='days'?86400000:0));
    if (n.unit==='business days') for (let i=0;i<n.amount;) {
      due = new Date(due.getTime()+86400000);
      if (![0,6].includes(new Date(kolkataDayString(due)).getUTCDay())) i++;
    }
    if (n.time) due = new Date(`${kolkataDayString(due)}T${n.time}:00+05:30`);
    if (due<now) due = now;
  }
  const result = n.kind==='wait'?`Resume ${due.toISOString()}`:n.kind==='condition'?port:n.kind;
  return {next,due,step:{id:n.id,kind:n.kind,at:now.toISOString(),result,port}};
}
export function eligible(t:Step,data:Data,now:Date) {
  return matches(t,data,now) && !(t.stopReply && data.replied) && !(t.onlyDue && t.source==='payments' && !(Number(data.overdueAmount)>0));
}
export function route(g:Graph,n:Step,data:Data,now:Date,loops:Loop[]) {
  const ports=['first','second'].filter((_,i)=>matches({rules:[n.rules[i]]},data,now));
  if(!ports.length) ports.push('fallback');
  if(n.kind==='switch') ports.splice(1);
  const dest=(port:string)=>outputs(g,n).find(e=>e.port===port)?.to;
  const routes=ports.map(dest);
  check(routes.every(Boolean),'Connect the selected route');
  if(n.kind==='router') loops.push({node:n.id,items:[],index:0,body:'',done:dest('done')!,routes:routes as string[],ports,results:[]});
  return {id:routes[0],ports};
}
export function loopItems(n:Step,list:any,data:Data,now:Date,batchSize?:number) {
  n=resolveTypedNode(n,data);
  const all:Data[]=Array.isArray(list)?list:[];
  let items=all;
  if(n.skipRules?.length) items=items.filter(it=>!matches({rules:n.skipRules,join:n.skipJoin}, {...data,item:it}, now));
  const skipped=all.length-items.length;
  const max=n.maxItems>0?n.maxItems:1000;
  const truncated=Math.max(0,items.length-max);
  if(truncated) items=items.slice(0,max);
  return {items:chunk(items,batchSize??n.batchSize??1),skipped,truncated,total:all.length};
}
