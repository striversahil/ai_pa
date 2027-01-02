// The test-run walker. It shares every branching, matching and expression helper
// with the scheduled runner and never touches the action services.
import { requireInput as check } from '../ap-flow/messaging/pure';
import { flattenAi,validateAiResult } from './model-output';
import { aggregate,describeMerge,mergeOutput,actionContent,slaPlan,simulatedAction,validateExtra } from './steps';
import { recipient } from './people';
import { getPath,interpolate,namedOutputs,outputVars,snapshot,enterLoop,finishItem,resolveFieldSelection,type Loop } from './expressions';
import { resolveTypedNode } from './typed-values';
import { decide,eligible,loopItems,matches,route,validate } from './engine';
import { recordFree,startedText,testInputs } from './inputs';
import { closePaths,PATH_END,entityType,actions,trigger,outputs,context,type Data,type Step,type Graph,type Trace } from './registry';

/** Reported as the walker reaches each step, so a canvas can follow a real run.
 * mirror: founder-os_frontend/src/integrations/workflow-run.ts RunEvent */
export type RunEvent=
  |{type:'started';seq:number;id:string;kind:string;from?:string;port?:string}
  |{type:'finished';seq:number;step:Trace};
type Unnumbered<T>=T extends any?Omit<T,'seq'>:never;

export function simulate(g:Graph,sample:Data) {
  const result=simulation(g,sample).next();
  check(result.done,'Unexpected CRM read in JSON simulation');
  return {trace:result.value.trace,sends:0};
}
// Yield only read-only lookups when the user selected a CRM record. JSON
// simulations stay synchronous and never touch the database or action services.
export function* simulation(g:Graph,sample:Data,until='',crm=false,testNode=false,emit?:(event:RunEvent)=>void):
  Generator<{node:Step;now:Date;state:Data},{trace:Trace[];input?:Data;output?:Data},Data> {
  validate(g,!until);
  g=closePaths(g);
  const t = trigger(g), trace:Trace[]=[];
  let now = new Date(sample.now||Date.now());
  const start = now.toISOString();
  const raw:Data = recordFree(t)?{}:{...(sample[t.source]||sample)};
  if(recordFree(t)||t.accepts?.length) Object.assign(raw,testInputs(t,sample.input));
  if (sample.customer&&t.source!=='customer') raw.customer = sample.customer;
  const data = context(t.source,raw,start);
  const loops:Loop[] = [];
  let n:Step|undefined = t, guard = 0, seq = 0;
  let at:Step|undefined, via:{id:string;port:string}|undefined;
  const report = (event:Unnumbered<RunEvent>) => emit?.({...event,seq:++seq} as RunEvent);
  const arrive = (node:Step) => {
    at=node;
    const links=via?g.edges.filter(e=>e.from===via!.id&&e.to===node.id):[];
    const link=links.find(e=>e.port===via!.port)||links[0];
    if(node.kind!=='note') report({type:'started',id:node.id,kind:node.kind,...(link?{from:link.from,port:link.port}:{})});
  };
  let state:Data = {...data,nodes:{}};
  let input:Data|undefined;
  const put = (extra:Data) => { state = {...state,...extra}; };
  const step = (node:Step,result:string,port:string,out:Data={port},outcome='ok'):Trace => {
    put({nodes:snapshot(state.nodes,node,out)});
    for(const loop of loops) (loop.visited??=[]).push(node.id);
    const entry:Trace={id:node.id,kind:node.kind,at:now.toISOString(),result,port,output:JSON.stringify(out),...(outcome!=='ok'?{outcome}:{})};
    via={id:node.id,port};
    report({type:'finished',step:entry});
    return entry;
  };
  const target = (node:Step,port:string) => outputs(g,node).find(e=>e.port===port)?.to;
  const leave = (loop:Loop,failure?:string) => {
    const next=finishItem(loop,state,failure);
    via={id:loop.node,port:next.done?'done':loop.ports?.[loop.index]||'next'};
    return next;
  };
  const fail = (node:Step,message:string) => {
    trace.push(step(node,message,'error',{error:message}));
    for(let i=loops.length-1;i>=0;i--) {
      const loop=loops[i];
      if(loop.routes||loop.errors!=='continue') continue;
      loops.splice(i+1);
      const next=leave(loop,message);
      if(next.done) loops.splice(i,1);
      put(next.patch);
      n=g.nodes.find(x=>x.id===next.id);
      return true;
    }
    return false;
  };
  try {
  while (guard++ < 500) {
    if(input) return {trace,input,output:state.nodes[until]};
    if (!n||n.id===PATH_END) {
      if (!loops.length) break;
      const next=leave(loops.at(-1)!);
      if(next.done) loops.pop();
      put(next.patch);
      n=g.nodes.find(x=>x.id===next.id);
      continue;
    }
    if(n.id===until&&n.kind==='trigger'&&!testNode) return {trace,input:state};
    arrive(n);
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
    if (n.kind==='trigger') { trace.push(step(n,startedText(t,data),'next',data)); n = g.nodes.find(x=>x.id===target(n!, 'next')); continue; }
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
        if(!target(n!,'error')) throw e;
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
    if (n.kind==='send_event') {
      try {
        const values=(n.inputs||[]).map((i:Data)=>`${i.name}="${interpolate(String(i.value||''),state)}"`);
        trace.push(step(n,`Would send ${n.eventName}${values.length?': '+values.join(', '):''}`,'next',{event:n.eventName,started:0}));
      } catch(e:any) { if(!fail(n,e.message)) throw e; continue; }
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='approval') {
      trace.push(step(n,`Preview · approval: ${interpolate(n.body,state)}`,'next'));
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (actions.includes(n.kind)) {
      try {
        const content = actionContent(n,state);
        const missing = n.kind==='email'&&!resolveFieldSelection(n.toField||'email',state)?'email':['campaign','whatsapp'].includes(n.kind)&&!resolveFieldSelection(n.phoneField||'phone',state)?'phone':'';
        const selected=crm&&['task','notify'].includes(n.kind)&&n.recipient?yield {node:n,now,state}:{};
        const out=simulatedAction({...n,employee:selected.employee||recipient(n,state)},content,now,{...state,entityType:entityType(t.source)});
        trace.push(step(n,`${missing?'Would hold · missing '+missing:'Preview'} · ${n.kind}: ${interpolate(n.subject||'',state)} ${content}`,'next',out,missing?'held':'ok'));
      } catch (e:any) { if(!fail(n,e.message)) break; continue; }
      const id = target(n,'next'); n = g.nodes.find(x=>x.id===id); continue;
    }
    if (n.kind==='stop') { trace.push(step(n,'End','')); n = undefined; continue; }
    if (n.kind==='note') { n = undefined; continue; }
    trace.push(step(n,`Preview · ${n.kind}`,'next')); const id = target(n,'next'); n = g.nodes.find(x=>x.id===id);
  }
  check(guard<=500,'Simulation step limit reached');
  } catch(e:any) {
    // Keep what already ran: the caller shows completed steps and this failure.
    const last=trace.at(-1);
    if(at&&!(last?.id===at.id&&last.port==='error')) trace.push(step(at,String(e.message),'error',{error:String(e.message)}));
    throw Object.assign(e,{trace,node:at?.id});
  }
  return {trace,input,output:input?state.nodes[until]:undefined};
}
