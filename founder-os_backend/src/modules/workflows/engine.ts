// Data-only graph. Both the simulator and the scheduled runner walk this interpreter.
import { requireInput as check } from '../ap-flow/messaging/pure';
import { kolkataDayString } from '../../shared/ist-time';
import { labelsOf,outputNames,flattenAi,validateAiResult } from './model-output';
export { aiOptions,flattenAi,validateAiResult } from './model-output';
import { aggregate,describeMerge,mergeOutput,slaPlan,simulatedAction,validateExtra } from './steps';
import { recipient } from './people';
import { checkEvent,transitions } from './events';
import { getPath,interpolate,namedOutputs,outputVars,snapshot,enterLoop,finishItem,validateReferences,resolveFieldSelection,type Loop } from './expressions';
import { isExpressionValue,resolveTypedNode } from './typed-values';
export { getPath,interpolate,resolveExpression } from './expressions';
import { sources,fields,actions,kinds,AI_OPS,UPDATE_FIELDS,ops,trigger,outputs,portList,fieldList,nextSlot,context,chunk,type Source,type Data,type Step,type Graph,type Trace } from './registry';
export { sources,fields,actions,kinds,AI_OPS,UPDATE_FIELDS,ops,trigger,outputs,portList,fieldList,nextSlot,context,chunk } from './registry';
export type { Source,Data,Step,Graph,Trace } from './registry';

const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const validId = (s:string)=>typeof s==='string' && /^[a-z0-9_-]{1,80}$/i.test(s);
const variableField = /^(item|index|records|output|child|ai|input|nodes)(\.|$)/;
export function validate(g:Graph,strict=true) {
  check(g && typeof g.name==='string' && g.name.trim() && g.name.length<=120 && JSON.stringify(g).length<90000,'Name your workflow (max 120 characters; graph under 90 KB)');
  check(Array.isArray(g.nodes) && g.nodes.length<=80 && Array.isArray(g.edges) && g.edges.length<=140,'Invalid graph size');
  const start = trigger(g);
  check(start && g.nodes.filter(n=>n.kind==='trigger').length===1 && Object.hasOwn(sources,start.source),'Choose one CRM trigger');
  const ids = new Set(g.nodes.map(n=>n.id));
  check(ids.size===g.nodes.length && g.nodes.every(n=>validId(n.id) && Number.isFinite(n.x) && Number.isFinite(n.y)),'Invalid or duplicate node');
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
  check(['created','updated','changed','schedule','manual','business','handover'].includes(start.mode),'Select a trigger');
  if (start.mode==='changed') check(base.includes(start.field) && !start.field.includes('.') && start.source!=='payments','Choose a stored field');
  if (start.source==='payments') check(['schedule','manual'].includes(start.mode),'Use a schedule for computed balances');
  if (start.mode==='schedule') {
    check(typeof start.times==='string' && start.times.split(',').every((s:string)=>time.test(s.trim())),'Use comma-separated HH:mm slots');
    check(/^[0-6]+$/.test(start.days),'Choose weekdays');
  }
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
      check(n.inputs===undefined || (Array.isArray(n.inputs)&&n.inputs.length<=20&&n.inputs.every((i:Data)=>i&&/^[a-zA-Z][\w]{0,40}$/.test(String(i.name||''))&&typeof i.value==='string')),'Invalid sub-workflow inputs');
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
    check(edges.length===ports.length && ports.every(p=>edges.some(e=>e.port===p)),`Connect every output of ${n.label||n.kind}`);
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
export function simulate(g:Graph,sample:Data) {
  const result=simulation(g,sample).next();
  check(result.done,'Unexpected CRM read in JSON simulation');
  return {trace:result.value.trace,sends:0};
}
// Yield only read-only lookups when the user selected a CRM record. JSON
// simulations stay synchronous and never touch the database or action services.
export function* simulation(g:Graph,sample:Data,until='',crm=false,testNode=false):
  Generator<{node:Step;now:Date;state:Data},{trace:Trace[];input?:Data;output?:Data},Data> {
  validate(g,!until);
  const t = trigger(g), trace:Trace[]=[];
  let now = new Date(sample.now||Date.now());
  const start = now.toISOString();
  const raw = {...(sample[t.source]||sample)};
  if (sample.customer&&t.source!=='customer') raw.customer = sample.customer;
  const data = context(t.source,raw,start);
  const loops:Loop[] = [];
  let n:Step|undefined = t, guard = 0;
  let state:Data = {...data,nodes:{}};
  let input:Data|undefined;
  const put = (extra:Data) => { state = {...state,...extra}; };
  const step = (node:Step,result:string,port:string,out:Data={port},outcome='ok'):Trace => {
    put({nodes:snapshot(state.nodes,node,out)});
    for(const loop of loops) (loop.visited??=[]).push(node.id);
    return {id:node.id,kind:node.kind,at:now.toISOString(),result,port,output:JSON.stringify(out),...(outcome!=='ok'?{outcome}:{})};
  };
  const target = (node:Step,port:string) => outputs(g,node).find(e=>e.port===port)?.to;
  const fail = (node:Step,message:string) => {
    trace.push(step(node,message,'error',{error:message}));
    for(let i=loops.length-1;i>=0;i--) {
      const loop=loops[i];
      if(loop.routes||loop.errors!=='continue') continue;
      loops.splice(i+1);
      const next=finishItem(loop,state,message);
      if(next.done) loops.splice(i,1);
      put(next.patch);
      n=g.nodes.find(x=>x.id===next.id);
      return true;
    }
    return false;
  };
  while (guard++ < 500) {
    if(input) return {trace,input,output:state.nodes[until]};
    if (!n) {
      if (!loops.length) break;
      const next=finishItem(loops.at(-1)!,state);
      if(next.done) loops.pop();
      put(next.patch);
      n=g.nodes.find(x=>x.id===next.id);
      continue;
    }
    if(n.id===until&&n.kind==='trigger'&&!testNode) return {trace,input:state};
    if (!eligible(t,state,now)) { trace.push(step(n,'Exit condition met','')); break; }
    if(n.id===until) {
      if(!testNode) return {trace,input:state};
      input=state;
    }
    if(n.kind!=='trigger'&&n.disabled){trace.push(step(n,'Disabled · skipped','next',{port:'next'},'skipped'));const next=target(n,'next')||outputs(g,n)[0]?.to;n=next?g.nodes.find(x=>x.id===next):undefined;continue;}
    if(n.kind!=='trigger' && sample.pinned && Object.prototype.hasOwnProperty.call(sample.pinned,n.id)) {
      const out = sample.pinned[n.id] as Data;
      put({nodes:{...(state.nodes||{}),[n.id]:out}});
      trace.push(step(n,'Pinned test data','next',out));
      const id=target(n,'next');n=g.nodes.find(x=>x.id===id);continue;
    }
    n=resolveTypedNode(n,state);
    const mergeChanges = (nodeId:string,key:string) => {
      const changes = sample[key]?.[nodeId];
      if (changes) state = context(t.source,{...state,...changes},start);
    };
    if (n.kind==='trigger') { trace.push(step(n,`${t.source} ${t.mode}`,'next',data)); n = g.nodes.find(x=>x.id===target(n!, 'next')); continue; }
    if(n.kind==='merge'||n.kind==='sla'||n.kind==='aggregate') {
      validateExtra(n,t.source);
      const extra=n.kind==='sla'&&crm?yield {node:n,now,state}:{};
      const out:Data=n.kind==='merge'?mergeOutput(n,state):n.kind==='aggregate'?aggregate(n,state):slaPlan({...n,employee:extra.employee||recipient(n,state)},{...state,...extra});
      if(out.records) put({records:out.records});
      trace.push(step(n,n.kind==='aggregate'?`${out.count} groups`:n.kind==='merge'?describeMerge(out):out.due?`SLA due ${out.due} · ${out.alerts.map((a:Data)=>`${a.stage} ${a.at}: ${a.body}`).join(' · ')}`:'Task closed','next',out));
      const id=target(n,'next');n=g.nodes.find(x=>x.id===id);continue;
    }
    if (n.kind==='condition') {
      const yes = matches(n,state,now), port = yes?'yes':'no';
      trace.push(step(n,port,port)); const id = target(n,port); n = g.nodes.find(x=>x.id===id); continue;
    }
    if(n.kind==='filter') {
      const node=n;
      let list=getPath(state,node.items);
      if(!Array.isArray(list)) list=Array.isArray(sample.records?.[node.id])?sample.records[node.id]:Array.isArray(sample.records)?sample.records:[];
      check(list.length<=1000,'Choose an array of up to 1,000 records');
      const records=list.filter((row:Data)=>matches({rules:node.rules,join:node.join},row,now,state));
      const out={records,count:records.length,skipped:list.length-records.length};
      put({records});trace.push(step(node,`Kept ${out.count}/${list.length} record(s)`,'next',out));
      const id=target(node,'next');n=g.nodes.find(x=>x.id===id);continue;
    }
    if(n.kind==='router'||n.kind==='switch') {
      const {id,ports}=route(g,n,state,now,loops);
      trace.push(step(n,ports.join(', '),ports[0],{ports}));
      n=g.nodes.find(x=>x.id===id);continue;
    }
    if (n.kind==='wait') {
      check(Number.isInteger(n.amount)&&n.amount>=0&&n.amount<=3650,'Invalid delay');
      const {next,due,step:entry} = decide(g,n,state,now);
      trace.push(step(n,entry.result,'next',{due:due.toISOString()})); now = due; mergeChanges(n.id,'changes'); n = g.nodes.find(x=>x.id===next); continue;
    }
    if (n.kind==='wait_event') {
      if (matches(n,state,now)) { trace.push(step(n,'Condition matched','received')); const id = target(n,'received'); n = g.nodes.find(x=>x.id===id); continue; }
      now = new Date(now.getTime()+n.timeout*(n.timeoutUnit==='minutes'?60000:n.timeoutUnit==='hours'?3600000:86400000));
      mergeChanges(n.id,'timeoutChanges');
      const port = matches(n,state,now)?'received':'timeout';
      trace.push(step(n,`Would wait until ${now.toISOString()}`,port));
      const id = target(n,port); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='foreach') {
      let list = getPath(state,n.items);
      if (typeof list==='string') { try { list = JSON.parse(list); } catch { list = []; } }
      const prep = loopItems(n,list,state,now);
      const items=prep.items;
      if (!items.length) { trace.push(step(n,prep.skipped?`No eligible items · ${prep.skipped} skipped`:'No items','done',{records:[],count:0,succeeded:0,failed:0,skipped:prep.skipped,truncated:prep.truncated,total:prep.total})); const id = target(n,'done'); n = g.nodes.find(x=>x.id===id); continue; }
      loops.push(enterLoop(n,items,state,target(n,'next')!,target(n,'done')!,prep.skipped));
      put({item:items[0],index:0});
      trace.push(step(n,`Item 1/${items.length}${prep.skipped?` · ${prep.skipped} skipped`:''}${prep.truncated?` · ${prep.truncated} over limit`:''}`,'next',
        {item:items[0],index:0,total:items.length,skipped:prep.skipped,truncated:prep.truncated}));
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='ai') {
      const mock = sample.ai?.[n.id];
      if (!mock) { trace.push(step(n,`Preview · AI ${n.operation} (set ai.${n.id} in test JSON)`,'next')); const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue; }
      try {
        const result = validateAiResult(n,mock); put(flattenAi(n.id,result));
        trace.push(step(n!,`AI ${n.operation}: ${JSON.stringify(result).slice(0,120)}`,'next',result));
        const id = target(n,'next'); n = g.nodes.find(x=>x.id===id);
      } catch (e:any) {
        trace.push(step(n!,e.message,'error')); const id = target(n!,'error'); n = g.nodes.find(x=>x.id===id);
      }
      continue;
    }
    if(n.kind==='transition') {
      try {
        const taskId=String(n.taskId?interpolate(String(n.taskId),state):state.id||state.entityId||'').trim();check(taskId,'Missing task ID for transition');
        const out={id:taskId,previous:state.status,status:n.to,entityType:state.entityType||'core_action',entityId:taskId};trace.push(step(n,`Would change ${state.status} to ${n.to}`,'next',out));
        put({status:n.to});const id=target(n,'next');n=g.nodes.find(x=>x.id===id);continue;
      } catch(e:any) { if(!fail(n!,e.message)) throw e; continue; }
    }
    if (n.kind==='update') {
      try {
        const fills:string[] = [];
        for (const [field,tpl] of Object.entries(n.fields||{})) {
          fills.push(`${field}="${interpolate(String(tpl),state)}"`);
        }
        trace.push(step(n,`Would fill if empty · ${n.target}: ${fills.join(', ')}`,'next'));
      } catch(e:any) { if(!fail(n,e.message)) throw e; continue; }
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='search') {
      const rows=Array.isArray(sample.records?.[n.id]) ? sample.records[n.id] : Array.isArray(sample.records) ? sample.records : [];
      const out=crm?yield {node:n,now,state}:{records:rows,count:rows.length,truncated:false};
      put({records:out.records}); trace.push(step(n,`Found ${out.count} record(s)${out.truncated?' · more matches available':''}`,'next',out));
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='set_output') {
      try {
        const values=namedOutputs(n,state);
        put(outputVars(values));
        trace.push(step(n,'Output values saved','next',values));
      } catch(e:any) { if(!fail(n,e.message)) throw e; continue; }
      const id=target(n,'next'); n=g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='run_workflow') {
      const out = sample.outputs?.[n.id] || {};
      put(outputVars(out));
      trace.push(step(n,`Would run workflow ${n.workflowId} v${n.revision}`,'next',out));
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='approval') {
      trace.push(step(n,`Preview · approval: ${interpolate(n.body,state)}`,'next'));
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (actions.includes(n.kind)) {
      try {
        const values:Data = {...state};
        for (const key of n.template?.variables||[]) {
          const field = String(n.mapping?.[key]||'');
          values[key] = field.startsWith('fixed:')?field.slice(6):getPath(state,field);
        }
        const content = interpolate(n.template?.body_text||n.body||n.templateId||'Choose template',values);
        const missing = n.kind==='email'&&!resolveFieldSelection(n.toField||'email',state)?'email':['campaign','whatsapp'].includes(n.kind)&&!resolveFieldSelection(n.phoneField||'phone',state)?'phone':'';
        const selected=crm&&['task','notify'].includes(n.kind)&&n.recipient?yield {node:n,now,state}:{};
        const out=simulatedAction({...n,employee:selected.employee||recipient(n,state)},content,now,{...state,entityType:sources[t.source as Source]});
        trace.push(step(n,`${missing?'Would hold · missing '+missing:'Preview'} · ${n.kind}: ${interpolate(n.subject||'',state)} ${content}`,'next',out));
      } catch (e:any) { if(!fail(n,e.message)) break; continue; }
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='stop') { trace.push(step(n,'End','')); n = undefined; continue; }
    if (n.kind==='note') { n = undefined; continue; }
    trace.push(step(n,`Preview · ${n.kind}`,'next')); const id = target(n,'next'); n = g.nodes.find(x=>x.id===id);
  }
  check(guard<=500,'Simulation step limit reached');
  return {trace,input,output:input?state.nodes[until]:undefined};
}
