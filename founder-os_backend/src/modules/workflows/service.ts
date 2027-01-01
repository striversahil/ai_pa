import { pagedQuery,searchClause,type PageRequest } from '../../shared/paging';
import { record } from '../ap-flow/messaging/audit';
import { destination,requireInput as check } from '../ap-flow/messaging/pure';
import { isolated } from '../integrations/gateway/adapters/ap-flow';
import { UPDATE_FIELDS,fieldList,ops,sources,validate,nextSlot,trigger,type Data,type Graph } from './engine';
import { testDraft } from './preview';
import { enrollment } from './runner';
import { preparePublication } from './actions';
import { current } from './records';

export async function library(env:any) {
  const [employees,workflows]=await Promise.all([
    env.DB.prepare('SELECT id,name FROM HumanResourcesMember WHERE deleted=0 AND active=1 ORDER BY name').all(),
    env.DB.prepare('SELECT w.id,w.name,w.live AS revision FROM hlp_workflow w WHERE w.live IS NOT NULL AND w.enabled=1 ORDER BY w.name LIMIT 100').all(),
  ]);
  return {sandbox:isolated(env),employees:employees.results,workflows:workflows.results,updates:UPDATE_FIELDS,ops,
    fields:Object.fromEntries((Object.keys(sources) as (keyof typeof sources)[]).map(k=>[k,fieldList(k)]))};
}
async function checkSubflows(db:any,graph:Graph,selfId:string,seen:Set<string>,depth=0){
  check(depth<4,'Sub-workflow nesting depth exceeded');
  for(const n of graph.nodes.filter(n=>n.kind==='run_workflow')){
    check(n.workflowId!==selfId,'A workflow cannot call itself');
    check(!seen.has(n.workflowId),'Sub-workflow cycle detected');
    const row=await db.prepare(`SELECT w.enabled,v.graph FROM hlp_workflow w JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=?
      WHERE w.id=?`).bind(n.revision,n.workflowId).first();
    check(row&&row.enabled,'Sub-workflow must be published and active');
    await checkSubflows(db,JSON.parse(row.graph),selfId,new Set([...seen,n.workflowId]),depth+1);
  }
}
export function page(db:any,req:PageRequest,kind:string) {
  const flows=kind==='flows';
  const search=searchClause(flows?['w.name']:['w.name','r.state','r.ref','r.reason'],req.q);
  return pagedQuery(db,{
    from:flows?'hlp_workflow w':'hlp_workflow_run r JOIN hlp_workflow w ON w.id=r.workflow',
    select:flows?`w.id,w.name,w.live,w.enabled,w.slot,w.revision,w.error,w.updatedAt,
      (SELECT json_extract(v.graph,'$.nodes['||j.key||'].mode')='manual' FROM hlp_workflow_version v,json_each(v.graph,'$.nodes') j WHERE v.workflow=w.id AND v.revision=w.live AND json_extract(j.value,'$.kind')='trigger') manual,
      (SELECT COUNT(*) FROM hlp_workflow_run r WHERE r.workflow=w.id) runs,
      (SELECT COUNT(*) FROM hlp_workflow_run r WHERE r.workflow=w.id AND state='complete') completed`:'r.*,w.name',
    where:[search.sql,kind==='scheduled'?`r.state IN ('waiting','held','approval','paused')`:''],binds:search.binds,
    orderBy:flows?'w.updatedAt DESC,w.id':kind==='scheduled'?'r.due,r.id':'r.stamp DESC,r.id',
  },req);
}
export async function details(db:any,id:string,revision:string) {
  const item=await db.prepare('SELECT * FROM hlp_workflow WHERE id=?').bind(id).first();
  check(item,'Workflow not found');
  const versions=await db.prepare('SELECT revision,publishedAt FROM hlp_workflow_version WHERE workflow=? ORDER BY revision DESC').bind(id).all();
  const text=revision?(await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(id,Number(revision)).first())?.graph:item.draft;
  check(text,'Unknown version');
  return {id,revision:item.revision,graph:JSON.parse(text),versions:versions.results};
}
async function save(db:any,actor:string,input:Data,now:string) {
  validate(input.graph,false);
  const id=input.id||crypto.randomUUID();
  const values=[input.graph.name,JSON.stringify(input.graph),now,id];
  const write=input.id?db.prepare('UPDATE hlp_workflow SET name=?,draft=?,updatedAt=?,revision=revision+1 WHERE id=? AND revision=?').bind(...values,input.revision)
    :db.prepare('INSERT INTO hlp_workflow(name,draft,updatedAt,id,revision) VALUES(?,?,?,?,1)').bind(...values);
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
export async function command(env:any,actor:string,input:Data,now=new Date()) {
  const {action,id,revision}=input,db=env.DB;
  if(action==='test') return testDraft(db,input,now);
  if(action==='save') return save(db,actor,input,now.toISOString());
  if(action==='pauseAll') return record(db,actor,'all','pause workflows',[db.prepare('UPDATE hlp_workflow SET enabled=0 WHERE enabled=1')]);
  if(['consent','retry','approve','suspend','cancel'].includes(action)) return controlRun(db,actor,input,now);
  if(action==='pause') return record(db,actor,id,'pause workflow',[db.prepare('UPDATE hlp_workflow SET enabled=0 WHERE id=?').bind(id)]);
  check(!isolated(env),'Live execution is disabled on staging');
  const w=await db.prepare('SELECT * FROM hlp_workflow WHERE id=?').bind(id).first();
  check(w && w.revision===revision,'Reopen the latest revision');
  if(action==='manual') {
    const v=await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(id,w.live).first();
    check(w.enabled && v && trigger(JSON.parse(v.graph)).mode==='manual' && String(input.ref||'').trim(),'Select a live manual workflow and record');
    check(await record(db,actor,id,'manual run',[enrollment(db,{...w,...v},input.ref,crypto.randomUUID(),now.toISOString())]),'Already enrolled');return;
  }
  check(action==='publish'||action==='resume'&&w.live,'Unknown command');
  const resume=action==='resume';
  const graph:Graph=JSON.parse(resume?(await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(id,w.live).first()).graph:w.draft);
  validate(graph);
  const t=trigger(graph);
  const cap=t.cap===undefined?2:t.cap;
  check(Number.isInteger(cap)&&cap>=1&&cap<=10,'Daily cap must be 1–10');
  if(!resume) {
    await preparePublication(db,graph);
    await checkSubflows(db,graph,id,new Set([id]));
  }
  const slot=t.mode==='schedule'?nextSlot(t,now):'';
  const writes=[db.prepare(`UPDATE hlp_workflow SET live=?,enabled=1,error='',slot=?,cursor=CASE WHEN ?='' THEN (SELECT IFNULL(MAX(rowid),0) FROM core_log) ELSE 0 END
    WHERE id=? AND revision=? AND ${resume?'enabled=0':'live IS NOT revision'}`).bind(resume?w.live:revision,slot,slot,id,revision)];
  if(!resume) writes.push(db.prepare(`INSERT OR IGNORE INTO hlp_workflow_version(workflow,revision,graph,publishedAt)
    SELECT id,revision,?,? FROM hlp_workflow WHERE id=? AND revision=? AND live=revision`).bind(JSON.stringify(graph),now.toISOString(),id,revision));
  check(await record(db,actor,id,action,writes),'Already published or changed');
}
