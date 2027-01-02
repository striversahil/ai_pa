import { requireInput as check } from '../ap-flow/messaging/pure';
import { closePaths,eligible,interpolate,matches,outputs,route,trigger,validate,type Data,type Graph,type Step } from './engine';
import { resolveTypedNode } from './typed-values';
import type { Rule, RuleAction } from '../ops/rules';

const runnable=['trigger','condition','switch','router','notify','task','stop','note'];
const earlierStep=/({{\s*(\$json\.)?|"field":")nodes\./;

/** Refuse to publish anything the event dispatcher would have to skip. */
export function checkOpsGraph(graph:Graph,rule:Rule) {
  validate(graph);
  check(trigger(graph).eventType===rule.eventType,`The trigger must stay on ${rule.eventType}, the event this rule handles`);
  for(const n of graph.nodes) {
    if(n.kind==='trigger'||n.kind==='note'||n.disabled) continue;
    const name=`Step “${n.label||n.kind}”`;
    check(runnable.includes(n.kind),`${name} (${n.kind.replace(/_/g,' ')}) cannot run in an Ops rule. Remove or disable it before publishing.`);
    check(!earlierStep.test(JSON.stringify(n)),`${name} uses the output of an earlier step, which an Ops rule cannot do`);
    if(!['notify','task'].includes(n.kind)) continue;
    check(!n.recipient||['explicit','field'].includes(n.recipient),`${name} needs a named person; Ops rules cannot look up “${n.recipient}”`);
    check(n.recipient==='field'?n.employeePath:n.employee,`${name} has no recipient`);
  }
}

function action(n:Step,data:Data,rule:Rule):RuleAction {
  const person=n.recipient==='field'?`{{${n.employeePath}}}`:String(n.employee||'');
  check(n.recipient==='field'?n.employeePath:person,`${n.label||n.kind} has no recipient`);
  if(n.kind==='notify') return {kind:'notify',params:{employeeIds:[person],
    title:interpolate(String(n.title||n.label||rule.name||rule.eventType),data),body:interpolate(String(n.body||''),data)}};
  return {kind:'task',params:{
    assigneeId:person,title:interpolate(String(n.body||n.label||rule.name||'Task'),data),
    category:n.category||`ops:${rule.eventType}`,dueInHours:Number(n.hours||0),
    ...(n.priority?{priority:String(n.priority).toLowerCase()}:{}),
  }};
}

/** Walk a published visual workflow for one Ops ledger row and project its
 * task/notify steps into the Ops action contract. Branching, trigger filters and
 * disabled steps use the engine's own helpers, so a rule sends what its test
 * showed without a second side-effect path. Anything unsupported throws. */
export function visualRule(graph:Graph,rule:Rule,entry:Data,now:Date):Rule {
  graph=closePaths(graph);
  // Ops rows carry changes/payload; expose both flat and nested values.
  const data:Data={...entry,...(entry.changes||{}),...(entry.payload||{}),changes:entry.changes||{},payload:entry.payload||{}};
  const at=(id?:string)=>graph.nodes.find(n=>n.id===id);
  const to=(n:Step,port:string)=>at(outputs(graph,n).find(e=>e.port===port)?.to);
  const actions:RuleAction[]=[];
  const start=trigger(graph);
  let declined=!eligible(start,data,now),steps=0;
  function walk(first?:Step) {
    for(let n=first;n;) {
      check(++steps<=500,'Workflow step limit reached');
      if(n.kind!=='trigger'&&n.disabled) {n=to(n,'next')||at(outputs(graph,n)[0]?.to);continue;}
      check(runnable.includes(n.kind),`${n.label||n.kind} cannot run in an Ops rule`);
      n=resolveTypedNode(n,data);
      if(n.kind==='stop'||n.kind==='note') return;
      if(n.kind==='condition') {
        const yes=matches(n,data,now);
        if(!yes) declined=true;
        n=to(n,yes?'yes':'no');
      } else if(n.kind==='switch'||n.kind==='router') {
        const {id,ports}=route(graph,n,data,now,[]);
        if(n.kind==='switch') {n=at(id);continue;}
        for(const port of ports) walk(to(n,port));
        n=to(n,'done');
      } else {
        if(n.kind!=='trigger') actions.push(action(n,data,rule));
        n=to(n,'next');
      }
    }
  }
  if(!declined) walk(start);
  // A condition that led nowhere means the rule did not match this event.
  if(declined&&!actions.length) return {...rule,condition:{all:[{path:'eventType',op:'eq',value:'\u0000__no_visual_match__'}]},actions:[]};
  // The visual conditions are the only gate once the rule is converted.
  return {...rule,condition:{},actions};
}
