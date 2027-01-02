import { interpolate,matches,outputs,trigger,type Data,type Graph,type Step } from './engine';
import type { Rule, RuleAction } from '../ops/rules';

/** Evaluate the imported visual workflow against an Ops ledger row and project
 * its task/notify actions back into the existing Ops action contract. This is
 * how edits made in the visual builder drive the single event dispatcher during
 * shadow and live migration without creating a second side-effect path. */
export function visualRule(graph:Graph,rule:Rule,entry:Data,now:Date):Rule {
  const t=trigger(graph);
  if(!t) return rule;
  // Ops rows carry changes/payload; expose both flat and nested values.
  const data:Data={...entry,...(entry.changes||{}),...(entry.payload||{}),changes:entry.changes||{},payload:entry.payload||{}};
  const target=(n:Step,port:string)=>outputs(graph,n).find(e=>e.port===port)?.to;
  let node:Step|undefined=graph.nodes.find(n=>n.id===t.id);
  const visited=new Set<string>();
  let matched=true;
  const actions:RuleAction[]=[];
  while(node&&!visited.has(node.id)) {
    visited.add(node.id);
    if(['condition','switch','router'].includes(node.kind)) {
      const yes=node.kind==='condition'?matches(node,data,now):matches({rules:[node.rules?.[0]],join:'all'},data,now);
      if(node.kind==='condition'&&!yes){matched=false;break;}
      const port=node.kind==='condition'?(yes?'yes':'no'):(yes?'first':'fallback');
      const next=target(node,port);
      node=next?graph.nodes.find(n=>n.id===next):undefined;
      continue;
    }
    if(node.kind==='stop'||node.kind==='note') break;
    if(node.kind==='notify') {
      const recipients:RuleAction['params']={};
      const ids=node.recipient==='field'?[`{{${node.employeePath||'employee'}}}`]:node.employee?[String(node.employee)]:[];
      if(ids.length) {
        recipients.employeeIds=ids;
        recipients.title=interpolate(String(node.title||node.label||rule.name||rule.eventType),data);
        recipients.body=interpolate(String(node.body||''),data);
        actions.push({kind:'notify',params:recipients});
      }
    } else if(node.kind==='task') {
      const assignee=node.recipient==='field'?`{{${node.employeePath||'employee'}}}`:(node.employee?String(node.employee):'');
      if(assignee) actions.push({kind:'task',params:{
        assigneeId:assignee,title:interpolate(String(node.body||node.label||rule.name||'Task'),data),
        category:node.category||`ops:${rule.eventType}`,dueInHours:Number(node.hours||0),
        ...(node.priority?{priority:String(node.priority).toLowerCase()}:{}),
      }});
    } else if(node.kind==='ignore') {
      actions.length=0;actions.push({kind:'ignore',params:{}});
    }
    if(node.kind==='trigger') { node=graph.nodes.find(n=>n.id===target(node!,'next')); continue; }
    const next=target(node,'next');node=next?graph.nodes.find(n=>n.id===next):undefined;
  }
  if(!matched) return {...rule,condition:{all:[{path:'eventType',op:'eq',value:'\u0000__no_visual_match__'}]},actions:[]};
  // Original rule condition still evaluated by the Ops engine; keep it so a
  // visual condition added later is the only active gate when converted.
  return {...rule,condition:{},actions};
}
