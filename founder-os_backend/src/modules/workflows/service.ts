import { pagedQuery,searchClause,type PageRequest } from '../../shared/paging';
import { record } from '../ap-flow/messaging/audit';
import { destination,requireInput as check } from '../ap-flow/messaging/pure';
import { isolated } from '../integrations/gateway/adapters/ap-flow';
import { STAGE_FIELDS } from './registry';
import { stageMove } from './stage-moves';
import { UPDATE_FIELDS,fieldList,ops,sources,validate,nextSlot,trigger,type Data,type Graph,type RunEvent } from './engine';
import { businessEvents,transitions } from './events';
import { testDraft } from './preview';
import { enrollment } from './runner';
import { preparePublication } from './actions';
import { current } from './records';
import { visibility,permissions } from './access';
import { checkCall,recordFree,startInput } from './inputs';
import { ensureHook } from './hooks';
import type { MeResponse } from '../auth/types';
import { slaTemplates } from './templates';
import { fieldCatalog } from './input-fields';
import { visualEditorEnabled } from './flags';
import { nodeOutputs } from './expressions';
import { isExpressionValue } from './typed-values';
export const CLASSIFICATIONS=['general-automation','task-automation','sla-policy','escalation-policy','notification-policy','event-resolution','sub-workflow'] as const;
export function classifyGraph(graph:Graph):string {
  if(graph.nodes.some(n=>n.kind==='sla')) return 'sla-policy';
  if(trigger(graph)?.mode==='handover') return 'event-resolution';
  if(trigger(graph)?.mode==='called') return 'sub-workflow';
  if(graph.nodes.some(n=>['run_workflow'].includes(n.kind))&&graph.nodes.every(n=>['trigger','run_workflow','set_output','stop','note'].includes(n.kind))) return 'sub-workflow';
  if(graph.nodes.some(n=>['transition','task','foreach','update','merge','aggregate','filter','router','switch','wait','wait_event','search'].includes(n.kind))) return 'task-automation';
  if(graph.nodes.some(n=>['notify','email','whatsapp','campaign'].includes(n.kind))) return 'notification-policy';
  return 'general-automation';
}

export async function library(env:any) {
  const [employees,workflows]=await Promise.all([
    env.DB.prepare('SELECT id,name FROM HumanResourcesMember WHERE deleted=0 AND active=1 ORDER BY name').all(),
    env.DB.prepare(`SELECT w.id,w.name,w.live AS revision,(SELECT j.value FROM json_each(v.graph,'$.nodes') j WHERE json_extract(j.value,'$.kind')='trigger') start
      FROM hlp_workflow w JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=w.live
      WHERE w.live IS NOT NULL AND w.enabled=1 AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)
      ORDER BY w.name LIMIT 100`).all(),
  ]);
  return {sandbox:isolated(env),employees:employees.results,
    workflows:workflows.results.map(({start,...w}:Data)=>{const t=JSON.parse(start||'{}');return {...w,mode:t.mode||'',eventName:t.eventName||'',accepts:t.accepts||[]};}),updates:UPDATE_FIELDS,ops,stages:STAGE_FIELDS,
    businessEvents,transitions,templates:slaTemplates(),
    features:{visualEditor:visualEditorEnabled(env)},
    nodeFields:fieldCatalog(),nodeOutputs,
    fields:Object.fromEntries((Object.keys(sources) as (keyof typeof sources)[]).map(k=>[k,fieldList(k)]))};
}
async function checkSubflows(db:any,graph:Graph,selfId:string,seen:Set<string>,depth=0){
  check(depth<4,'Sub-workflow nesting depth exceeded');
  for(const n of graph.nodes.filter(n=>n.kind==='run_workflow')){
    check(n.workflowId!==selfId,'A workflow cannot call itself');
    check(!seen.has(n.workflowId),'Sub-workflow cycle detected');
    const row=await db.prepare(`SELECT w.enabled,w.name,v.graph FROM hlp_workflow w JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=?
      WHERE w.id=? AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)`).bind(n.revision,n.workflowId).first();
    check(row&&row.enabled,'Sub-workflow must be published and active');
    check(!recordFree(trigger(graph))||recordFree(trigger(JSON.parse(row.graph))),'That sub-workflow needs a CRM record, which this trigger does not have');
    const child=trigger(JSON.parse(row.graph));
    if(child.mode==='called') checkCall(child,n.inputs||[],row.name);
    await checkSubflows(db,JSON.parse(row.graph),selfId,new Set([...seen,n.workflowId]),depth+1);
  }
}
export async function page(db:any,req:PageRequest,kind:string,me?:MeResponse,filters:Data={}) {
  const flows=kind==='flows';
  const search=searchClause(flows?['w.name','w.folder','w.labels','u.name']:['w.name','r.state','r.ref','r.reason'],req.q);
  const scope=visibility(me);
  const where=[scope.sql,search.sql,kind==='scheduled'?`r.state IN ('waiting','held','approval','paused')`:''];
  const binds=[...scope.binds,...search.binds];
  for(const [key,column] of Object.entries({folder:'w.folder',owner:'w.ownerId',workflow:'w.id',classification:'w.classification'})) {
    if(filters[key]) {where.push(column+'=?');binds.push(filters[key]);}
  }
  if(filters.run&&!flows) {where.push('r.id=?');binds.push(filters.run);}
  if(filters.label) {where.push('EXISTS (SELECT 1 FROM json_each(w.labels) WHERE value=?)');binds.push(filters.label);}
  if(filters.trigger) {where.push(`EXISTS (SELECT 1 FROM json_each(w.draft,'$.nodes') j WHERE json_extract(j.value,'$.kind')='trigger' AND json_extract(j.value,'$.source')=?)`);binds.push(filters.trigger);}
  if(filters.failed==='1') where.push(`EXISTS (SELECT 1 FROM hlp_workflow_run fr WHERE fr.workflow=w.id AND fr.state IN ('held','uncertain'))`);
  if(filters.mine==='1'&&me) {where.push('w.ownerId=?');binds.push(me.user.id);}
  if(filters.shared==='1'&&me) {where.push('w.ownerId<>?');binds.push(me.user.id);}
  if(filters.employee) {where.push(`w.draft LIKE ?`);binds.push(`%${String(filters.employee).replace(/[%_]/g,'')}%`);}
  if(filters.state) {
    where.push(flows?`(CASE WHEN w.live IS NULL THEN 'draft' WHEN w.enabled=1 THEN 'live' ELSE 'paused' END)=?`:'r.state=?');
    binds.push(filters.state);
  }
  if(filters.group) where.push(filters.group==='sla'?`(w.classification='sla-policy' OR (w.classification='' AND EXISTS (SELECT 1 FROM json_each(w.draft,'$.nodes') j WHERE json_extract(j.value,'$.kind')='sla')))`:`NOT (w.classification='sla-policy' OR (w.classification='' AND EXISTS (SELECT 1 FROM json_each(w.draft,'$.nodes') j WHERE json_extract(j.value,'$.kind')='sla')))`);
  if(flows) {
    const archived="EXISTS (SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)";
    if(filters.archived==='1') where.push(archived);
    else if(filters.archived!=='all') where.push(`NOT ${archived}`);
  }
  const result=await pagedQuery<Data>(db,{
    from:(flows?'hlp_workflow w':'hlp_workflow_run r JOIN hlp_workflow w ON w.id=r.workflow')+' LEFT JOIN auth_user u ON u.id=w.ownerId',
    select:`w.grants,w.ownerId,u.name ownerName,w.folder,w.labels,w.accessVersion,w.classification,`+(flows?`w.id,w.name,w.live,w.enabled,w.slot,w.revision,w.error,w.updatedAt,
      EXISTS (SELECT 1 FROM hlp_workflow_archive ar WHERE ar.workflow=w.id) archived,
      (SELECT json_extract(v.graph,'$.nodes['||j.key||'].mode') FROM hlp_workflow_version v,json_each(v.graph,'$.nodes') j WHERE v.workflow=w.id AND v.revision=w.live AND json_extract(j.value,'$.kind')='trigger') startsBy,
      (SELECT COUNT(*) FROM hlp_workflow_run r WHERE r.workflow=w.id) runs,
      (SELECT COUNT(*) FROM hlp_workflow_run r WHERE r.workflow=w.id AND state='complete') completed`:
      `r.id,r.workflow,r.node,r.state,r.ref,r.revision,r.reason,r.due,r.started,r.stamp,r.trace,w.name`),
    where,binds,
    orderBy:flows?'w.updatedAt DESC,w.id':kind==='scheduled'?'r.due,r.id':'r.stamp DESC,r.id',
  },req);
  for(const row of result.rows) {
    row.rights=me?permissions(me,row):[];
    row.labels=JSON.parse(row.labels);
    if(flows) {row.archived=!!row.archived;row.manual=row.startsBy?Number(row.startsBy==='manual'):null;}
    if(me&&!me.isRoot) delete row.grants;else row.grants=JSON.parse(row.grants);
  }
  return result;
}
export async function details(db:any,id:string,revision:string) {
  const item=await db.prepare('SELECT * FROM hlp_workflow WHERE id=?').bind(id).first();
  check(item,'Workflow not found');
  const versions=await db.prepare('SELECT revision,publishedAt FROM hlp_workflow_version WHERE workflow=? ORDER BY revision DESC').bind(id).all();
  const text=revision?(await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(id,Number(revision)).first())?.graph:item.draft;
  check(text,'Unknown version');
  return {id,revision:item.revision,graph:JSON.parse(text),versions:versions.results,classification:item.classification||classifyGraph(JSON.parse(text))};
}
async function save(db:any,actor:string,input:Data,now:string) {
  validate(input.graph,false);
  const id=input.id||crypto.randomUUID();
  const classification=classifyGraph(input.graph);
  const write=input.id
    ? db.prepare(`UPDATE hlp_workflow SET name=?,draft=?,updatedAt=?,revision=revision+1,classification=CASE WHEN classification='' THEN ? ELSE classification END WHERE id=? AND revision=?`)
        .bind(input.graph.name,JSON.stringify(input.graph),now,classification,id,input.revision)
    : db.prepare('INSERT INTO hlp_workflow(id,name,draft,revision,ownerId,updatedAt,classification) VALUES(?,?,?,1,?,?,?)')
        .bind(id,input.graph.name,JSON.stringify(input.graph),actor,now,classification);
  check(await record(db,actor,id,'save workflow',[write]),'Draft changed elsewhere. Reopen it.');
  return {id,revision:input.id?input.revision+1:1};
}
async function controlRun(db:any,actor:string,input:Data,now:Date) {
  const {action,id}=input;
  const r=await db.prepare(`SELECT r.*,v.graph FROM hlp_workflow_run r JOIN hlp_workflow_version v ON r.workflow=v.workflow AND r.revision=v.revision WHERE r.id=?`).bind(id).first();
  check(r,'Unknown execution');
  if(action==='consent') {
    const graph=JSON.parse(r.graph),n=graph.nodes.find((s:Data)=>s.id===r.node);
    const data=await current(db,trigger(graph),r.ref,r.started,now);
    const phone=destination(data?.phone);
    const proof=String(input.evidence||'').trim();
    check(phone&&n?.purpose && (!proof||proof.length>=8&&proof.length<=500),'Supply consent date and source or clear to revoke');
    return record(db,actor,id,'workflow consent',[db.prepare(`INSERT INTO hlp_apflow_consent(phone,kind,evidence,updatedAt) VALUES(?,?,?,?)
      ON CONFLICT(phone,kind) DO UPDATE SET evidence=excluded.evidence,updatedAt=excluded.updatedAt`).bind(phone,n.purpose,proof,now.toISOString())]);
  }
  const valid:Record<string,string[]>={retry:['held','paused'],approve:['approval'],cancel:['approval','waiting','paused','held'],suspend:['waiting']};
  check(valid[action]?.includes(r.state),'Execution changed');
  const state=action==='cancel'?'stopped':action==='suspend'?'paused':'waiting';
  check(await record(db,actor,id,action,[db.prepare(`UPDATE hlp_workflow_run SET state=?,stamp=?,reason='' WHERE id=? AND state=? AND stamp=?`)
    .bind(state,now.toISOString(),id,r.state,r.stamp)]),'Execution changed');
}
export async function command(env:any,actor:string,input:Data,now=new Date(),emit?:(event:RunEvent)=>void) {
  const {action,id,revision}=input,db=env.DB;
  if(action==='test') return testDraft(db,input,now,emit);
  if(action==='validate') {
    try { validate(input.graph as Graph,true); return {valid:true,errors:[]} as any; }
    catch(e:any) { return {valid:false,errors:[String(e?.message||'Invalid workflow')]} as any; }
  }
  if(action==='save') return save(db,actor,input,now.toISOString());
  if(action==='pauseAll') return record(db,actor,'all','pause workflows',[db.prepare('UPDATE hlp_workflow SET enabled=0 WHERE enabled=1')]);
  if(['consent','retry','approve','suspend','cancel'].includes(action)) return controlRun(db,actor,input,now);
  if(action==='pause') return record(db,actor,id,'pause workflow',[db.prepare('UPDATE hlp_workflow SET enabled=0 WHERE id=?').bind(id)]);
  const w=await db.prepare('SELECT * FROM hlp_workflow WHERE id=?').bind(id).first();
  check(w && w.revision===revision,'Reopen the latest revision');
  check(!await db.prepare('SELECT 1 FROM hlp_workflow_archive WHERE workflow=?').bind(id).first(),'Restore this archived workflow before activating it');
  if(action==='manual') {
    const v=await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(id,w.live).first();
    const t=v&&trigger(JSON.parse(v.graph)),runId=crypto.randomUUID();
    const ref=t&&recordFree(t)?`input:${runId}`:String(input.ref||'').trim();
    check(w.enabled && t?.mode==='manual' && ref,'Select a live manual workflow and record');
    const vars={...startInput(t,input.input),...(recordFree(t)?{actorId:actor}:{})};
    check(await record(db,actor,id,'manual run',[enrollment(db,{...w,...v},ref,crypto.randomUUID(),now.toISOString(),vars,runId)]),'Already enrolled');
    return {runId};
  }
  check(action==='publish'||action==='resume'&&w.live,'Unknown command');
  let opsManaged=false;
  try { opsManaged=!!await db.prepare('SELECT 1 FROM hlp_workflow_ops WHERE workflowId=? LIMIT 1').bind(id).first(); }
  catch(e:any) { if(!/no such table/i.test(String(e?.message||''))) throw e; }
  check(!opsManaged,'Ops-managed visual workflow cannot activate separately. Publish or switch its Ops route.');
  const resume=action==='resume';
  const graph:Graph=JSON.parse(resume?(await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(id,w.live).first()).graph:w.draft);
  validate(graph);
  const t=trigger(graph);
  // It accepts data from outside the CRM, so going live is the owner account's decision.
  if(['webhook','custom'].includes(t.mode)) check((await db.prepare('SELECT isRoot FROM auth_user WHERE id=?').bind(actor).first())?.isRoot,'Only the owner account can activate a webhook or custom event workflow');
  const cap=t.cap===undefined?2:t.cap;
  check(isExpressionValue(t.cap)||(Number.isInteger(cap)&&cap>=1&&cap<=10),'Daily cap must be 1–10');
  if(!resume) {
    await preparePublication(db,graph,isolated(env));
    await checkSubflows(db,graph,id,new Set([id]));
  }
  if(t.mode==='webhook') await ensureHook(env,actor,id,now);
  const slot=t.mode==='schedule'?nextSlot(t,now):'';
  const writes=[db.prepare(`UPDATE hlp_workflow SET live=?,enabled=1,error='',slot=?,cursor=CASE WHEN ?='' THEN (SELECT IFNULL(MAX(rowid),0) FROM ${stageMove(t)?'hlp_workflow_stage_move':'core_log'}) ELSE 0 END
    WHERE id=? AND revision=? AND ${resume?'enabled=0':'live IS NOT revision'}`).bind(resume?w.live:revision,slot,slot,id,revision)];
  if(!resume) writes.push(db.prepare(`INSERT OR IGNORE INTO hlp_workflow_version(workflow,revision,graph,publishedAt)
    SELECT id,revision,?,? FROM hlp_workflow WHERE id=? AND revision=? AND live=revision`).bind(JSON.stringify(graph),now.toISOString(),id,revision));
  check(await record(db,actor,id,action,writes),'Already published or changed');
}
