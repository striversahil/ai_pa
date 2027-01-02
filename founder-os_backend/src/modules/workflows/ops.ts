import { kolkataDayString,kolkataDayStartUtc } from '../../shared/ist-time';
import type { PageRequest } from '../../shared/paging';
import { record } from '../ap-flow/messaging/audit';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { isolated } from '../integrations/gateway/adapters/ap-flow';
import { getRuleForEdit,listRulesPage } from '../ops/api';
import { matchRules,validateRuleInput,type Rule } from '../ops/rules';
import type { EvalRow } from '../ops/conditions';
import type { Data } from './engine';
import { interpolate } from './expressions';
import { notifyOnce } from './delivery';
import { checkOpsGraph,visualRule } from './ops-visual';
import { deliveries } from '../ops/plan';
import type { Graph } from './engine';

const digest:Rule={id:'builtin:task-overdue',name:'Daily overdue task digest',eventType:'task.overdue',priority:0,
  enabled:true,condition:{},conditionHash:'',version:1,continueMatch:false,createdAt:'',updatedAt:'',note:'',
  actions:[{kind:'notify',params:{employeeIds:['{{assigneeId}}'],title:'Follow-up overdue',body:'{{title}}'}}]};
const inbound:Rule={...digest,id:'builtin:inbound-sla',name:'Inbound response SLA',eventType:'message.pending',
  actions:[
    {kind:'notify',params:{employeeIds:['Slack'],title:'Warning',body:'{{count}} messages approaching 15-min SLA deadline'}},
    {kind:'notify',params:{employeeIds:['Slack'],title:'Critical',body:'{{count}} messages breached 15-min SLA ({{consecutive}}x consecutive)'}},
  ]};
export const builtins=[digest,inbound];

// Event routes retain the Ops predicate vocabulary and ordered action list.
// Never register a second event consumer: only the selected plan is delivered.
export function project(rule:Rule) {
  return {eventType:rule.eventType,condition:rule.condition,continueMatch:rule.continueMatch,
    priority:rule.priority,actions:rule.actions};
}
function evaluate(rule:Rule,route:Data,row:EvalRow,now=new Date()):Rule {
  // A converted rule runs the visual version pinned at publication, never the
  // workflow's draft. Evaluation errors reach the caller, which records them.
  const {visual,visualRevision:_,...graph}=JSON.parse(route.graph);
  if(visual) return visualRule(visual as Graph,rule,row as Data,now);
  const actions=graph.actions.map((a:Data)=>{
    const params={...a.params};
    for(const field of ['title','body']) if(typeof params[field]==='string') params[field]=interpolate(params[field],row);
    return {kind:a.kind,params};
  });
  return {...rule,...graph,actions};
}

async function compare(db:any,route:Data,eventId:string,now:Date,matched:boolean,problem:string) {
  return db.prepare(`INSERT OR IGNORE INTO hlp_workflow_compare(ruleId,revision,eventId,day,matched,same,detail)
    VALUES(?,?,?,?,?,?,?)`).bind(route.ruleId,route.published,eventId,kolkataDayString(now),matched?1:0,problem?0:1,problem).run();
}
async function builtinRoute(db:any,rule:Rule) {
  if(!db?.prepare) return;
  try {
    return await db.prepare(`SELECT * FROM hlp_workflow_ops WHERE ruleId=? AND sourceVersion=? AND mode!='legacy'`)
      .bind(rule.id,rule.version).first();
  } catch { return; }
}

// Keep the existing monitor as the only clock and sender. Compare the actual
// message it would send, including its consecutive-breach counter.
export async function inboundAlert(db:any,now:Date,level:'warning'|'critical',count:number,consecutive:number,legacy:string) {
  const route=await builtinRoute(db,inbound);
  if(!route) return legacy;
  const eventId=`${level}:${Math.floor(+now/300000)}`;
  let proposed=legacy,problem='';
  try {
    const action=JSON.parse(route.graph).actions[level==='warning'?0:1];
    proposed=interpolate(action.params.body,{count,consecutive});
    if(proposed!==legacy) problem='Slack message differs';
  } catch {problem='Slack template error';}
  if(route.mode==='shadow') {
    await compare(db,route,eventId,now,true,problem).catch(()=>{});
    return legacy;
  }
  // The Slack adapter cannot confirm receipt. At most one attempt per slot.
  try {
    const claim=await db.prepare(`INSERT OR IGNORE INTO hlp_workflow_delivery(token,state,stamp) VALUES(?,'attempted',?)`)
      .bind(`inbound:${eventId}`,now.toISOString()).run();
    return claim.meta.changes?proposed:'';
  } catch {
    // Never interrupt the monitor's auto-resolution on an ambiguous reservation.
    console.error('[workflow] review inbound SLA reservation',eventId);
    return '';
  }
}

export async function overdueDigest(db:any,task:Data,eventId:string,now=new Date()) {
  const route=await builtinRoute(db,digest);
  let title='Follow-up overdue',body=String(task.title??'A follow-up is past its due date.');
  if(route&&route.mode!=='legacy') {
    let problem='';
    try {
      const params=JSON.parse(route.graph).actions[0].params;
      const proposed={title:interpolate(params.title,task),body:interpolate(params.body,task)};
      if(title!==proposed.title||body!==proposed.body) problem='Digest template differs';
      if(route.mode==='live') ({title,body}=proposed);
    } catch {problem='Digest template error';}
    if(route.mode==='shadow') await compare(db,route,eventId,now,true,problem).catch(()=>{});
  }
  return notifyOnce({DB:db},JSON.stringify(['digest',eventId,task.assigneeId]),{
    employeeId:task.assigneeId,title,body,entityType:'core_action',entityId:task.id,actionId:task.id,
  });
}

export async function routeOps(db:any,rules:Rule[],entry:EvalRow,legacy:Rule[],now=new Date()) {
  if(!rules.length) return legacy;
  let results:Data[];
  try {
    ({results}=await db.prepare(`SELECT w.* FROM hlp_workflow_ops w JOIN hlp_event_rule r ON r.id=w.ruleId
      WHERE r.eventType=? AND r.enabled=1 AND w.mode!='legacy'`).bind(entry.eventType).all());
  } catch {return legacy;}
  if(!results.length) return legacy;
  const shadows:Data[]=[],live=new Set<string>(),errors=new Set<string>();
  const candidate=rules.map(rule=>{
    const route=results.find((r:Data)=>r.ruleId===rule.id);
    if(!route||route.sourceVersion!==rule.version) return rule;
    if(route.mode==='shadow') shadows.push(route);
    else live.add(rule.id);
    try {return evaluate(rule,route,entry,now);}
    catch {
      errors.add(rule.id);return rule;
    }
  });
  const matched=matchRules(candidate,entry);
  if(shadows.length) {
    for(const route of shadows) {
      const a=legacy.find(r=>r.id===route.ruleId),b=matched.find(r=>r.id===route.ruleId);
      const same=!errors.has(route.ruleId)&&deliveries(a,entry)===deliveries(b,entry);
      await compare(db,route,entry.id!,now,!!a,same?'':errors.has(route.ruleId)?'Template error':'Match, recipients or action parameters differ')
        .catch(()=>{}); // evidence failures must never interrupt legacy delivery
    }
  }
  return legacy.map(r=>live.has(r.id)?candidate.find(c=>c.id===r.id)!:r);
}

function windowStart(now:Date) {return new Date(+kolkataDayStartUtc(now)-7*86400000);}
const evidence=`SELECT ruleId,revision,COUNT(*) observations,SUM(matched) hits,SUM(1-same) differences,
  COUNT(DISTINCT CASE WHEN day>=? AND day<? AND matched=1 AND same=1 THEN day END) cleanDays,
  MAX(CASE WHEN same=0 THEN detail END) problem FROM hlp_workflow_compare`;
export async function inventory(db:any,req:PageRequest,now:Date) {
  const page=await listRulesPage(db,req);
  const ids=page.rows.map(r=>r.id);
  ids.push(...builtins.map(r=>r.id));
  const {results}=await db.prepare(`SELECT w.*,wf.revision workflowRevision,s.observations,s.hits,s.differences,s.cleanDays,s.problem FROM hlp_workflow_ops w
    LEFT JOIN hlp_workflow wf ON wf.id=w.workflowId LEFT JOIN
    (${evidence} GROUP BY ruleId,revision) s ON s.ruleId=w.ruleId AND s.revision=w.published
    WHERE w.ruleId IN (SELECT value FROM json_each(?))`).bind(kolkataDayString(windowStart(now)),kolkataDayString(now),JSON.stringify(ids)).all();
  for(const r of results) {
    r.ready=r.cleanDays===7&&!r.differences&&Date.parse(r.since)<=+windowStart(now);
    r.linked=!!r.workflowRevision&&!builtins.some(b=>b.id===r.ruleId);
    r.visualRevision=JSON.parse(r.graph).visualRevision||0;
  }
  const routeFor=(id:string)=>results.find((w:Data)=>w.ruleId===id);
  return {...page,builtins:builtins.map(r=>({...r,route:routeFor(r.id),conditionJson:r===digest?
    'Open · next escalation due · once per task per IST day':'Pending messages · warning at 10 min · critical at 15 min · resolve after 30 min'})),
    rows:page.rows.map(r=>({...r,route:routeFor(r.id)}))};
}

async function editActions(db:any,rule:Rule,input:Data[]) {
  check(Array.isArray(input)&&input.length===rule.actions.length,'Check action count');
  const recipients=new Set<string>();
  const actions=rule.actions.map((a,i)=>{
    const changed=input[i]?.params;
    check(input[i]?.kind===a.kind&&changed&&typeof changed==='object','Check action type');
    const params:Data={...a.params};
    const fields=rule===inbound?['body']:a.kind==='task'?['title']:a.kind==='notify'?['title','body']:[];
    for(const k of fields) {
      const value=changed[k];
      if(value===undefined&&!builtins.includes(rule)) {delete params[k];continue;}
      check(typeof value==='string'&&value.trim()&&value.length<=1000,'Enter valid action templates');
      params[k]=value;
    }
    if(!builtins.includes(rule)&&a.kind!=='ignore') {
      const field=a.kind==='task'?'assigneeId':'employeeIds';
      const ids=a.kind==='task'?[changed[field]]:changed[field];
      check(Array.isArray(ids)&&ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&id.trim()),
        'Select unique recipients');
      if(JSON.stringify(params[field])!==JSON.stringify(changed[field])) {
        ids.forEach(id=>recipients.add(id));
        params[field]=changed[field];
      }
    }
    return {...a,params};
  });
  await activeEmployees(db,recipients);
  return actions;
}
async function activeEmployees(db:any,ids:Set<string>) {
  if(!ids.size) return;
  const row=await db.prepare(`SELECT COUNT(*) n FROM HumanResourcesMember WHERE active=1 AND deleted=0 AND
    id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...ids])).first();
  check(row.n===ids.size,'Choose active employees');
}

// Publication copies the linked workflow into the route, so later draft saves
// stay drafts. Built-in timers only take message templates and have no link.
async function pinVisual(db:any,rule:Rule,workflowId:string) {
  if(!workflowId||builtins.includes(rule)) return;
  const wf=await db.prepare('SELECT draft,revision FROM hlp_workflow WHERE id=?').bind(workflowId).first();
  if(!wf) return;
  const visual=JSON.parse(wf.draft) as Graph;
  checkOpsGraph(visual,rule);
  const known=rule.actions.flatMap(a=>a.kind==='task'?[a.params?.assigneeId]:a.params?.employeeIds as unknown[]||[]).map(String);
  await activeEmployees(db,new Set(visual.nodes.filter(n=>['notify','task'].includes(n.kind)&&!n.disabled&&n.recipient!=='field')
    .map(n=>String(n.employee)).filter(id=>!known.includes(id))));
  return {visual,visualRevision:wf.revision};
}

export async function migrateRule(env:any,actor:string,input:Data,now:Date) {
  const {id,action}=input,db=env.DB,at=now.toISOString();
  const rule=builtins.find(r=>r.id===id)??await getRuleForEdit(db,id);
  check(rule&&rule.version===input.version,'Rule changed. Refresh the inventory.');
  const old=await db.prepare('SELECT * FROM hlp_workflow_ops WHERE ruleId=?').bind(id).first();
  check((old?.revision||0)===input.revision,'Reload the latest event workflow');
  const revision=input.revision+1;
  let write;
  if(action==='shadow') {
    check(!old||old.mode!=='live','Roll back before replacing a live route');
    const graph=JSON.stringify({...project(rule),...await pinVisual(db,rule,old?.workflowId)});
    write=db.prepare(`INSERT INTO hlp_workflow_ops(ruleId,sourceVersion,graph,draft,mode,revision,published,since,updatedAt)
      VALUES(?,?,?,?,'shadow',?,?,?,?) ON CONFLICT(ruleId) DO UPDATE SET sourceVersion=excluded.sourceVersion,
      graph=excluded.graph,draft=excluded.draft,mode='shadow',revision=excluded.revision,published=excluded.published,
      since=excluded.since,updatedAt=excluded.updatedAt WHERE revision=? AND mode!='live'`)
      .bind(id,rule.version,graph,graph,revision,revision,at,at,input.revision);
  } else {
    check(old,'Import the rule first');
    const update=(set:string,...args:unknown[])=>db.prepare(`UPDATE hlp_workflow_ops SET ${set},updatedAt=?,revision=revision+1
      WHERE ruleId=? AND revision=?`).bind(...args,at,id,input.revision);
    if(action==='rollback') write=update("mode='legacy'");
    else {
      check(old.sourceVersion===rule.version&&old.mode!=='legacy','Source changed. Re-import into shadow.');
      if(action==='editRoute') {
        check(builtins.includes(rule)||!await db.prepare('SELECT 1 FROM hlp_workflow WHERE id=?').bind(old.workflowId).first(),
          'Edit this rule in its visual workflow, then publish it here');
        const graph={...project(rule),actions:await editActions(db,rule,input.actions)};
        const error=validateRuleInput({...rule,...graph});
        check(!error&&JSON.stringify(graph).length<60000,error||'Event workflow too large');
        write=update('draft=?',JSON.stringify(graph));
      } else if(action==='publishRoute') {
        check(old.mode!=='live'||!isolated(env),'Live execution disabled on staging');
        const graph=JSON.stringify({...JSON.parse(old.draft),...await pinVisual(db,rule,old.workflowId)});
        write=update('graph=?,draft=?,published=?,since=?',graph,graph,revision,at);
      } else {
        check(action==='cutover'&&old.mode==='shadow'&&old.draft===old.graph&&!isolated(env),'Publish the shadow version first. Staging cannot deliver.');
        const stats=await db.prepare(`${evidence} WHERE ruleId=? AND revision=?`).bind(kolkataDayString(windowStart(now)),kolkataDayString(now),id,old.published).first();
        check(rule.enabled&&stats.cleanDays===7&&!stats.differences&&Date.parse(old.since)<=+windowStart(now),
          'Requires seven complete IST days with matching deliveries and no differences');
        write=update("mode='live'");
      }
    }
  }
  check(await record(db,actor,id,'event workflow '+action,[write],{revision}),'Event workflow changed');
  return {revision};
}
