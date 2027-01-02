import type { MeResponse } from '../auth/types';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { record } from '../ap-flow/messaging/audit';
import { permit,requireAccess,visibility } from './access';
import { CLASSIFICATIONS, command } from './service';
import type { Data,Graph,Step } from './engine';

const trimmed=(v:unknown,max:number)=>String(v??'').trim().slice(0,max);
const isArchived=async(db:any,id:string)=>!!await db.prepare('SELECT 1 FROM hlp_workflow_archive WHERE workflow=?').bind(id).first();

export async function archiveWorkflow(db:any,actor:string,input:Data) {
  const {id,action}=input;
  check(typeof id==='string'&&id,'Choose a workflow');
  const row=await db.prepare('SELECT id,name FROM hlp_workflow WHERE id=?').bind(id).first();
  check(row,'Workflow not found');
  if(action==='archive') {
    check(!await isArchived(db,id),'Workflow is already archived');
    const writes=[db.prepare('INSERT INTO hlp_workflow_archive(workflow,actor,archived) VALUES(?,?,?)').bind(id,actor,new Date().toISOString()),
      db.prepare('UPDATE hlp_workflow SET enabled=0 WHERE id=?').bind(id)];
    check(await record(db,actor,id,'archive workflow',writes,{name:row.name}),'Workflow changed');
    return {id,archived:true};
  }
  check(action==='restore','Unknown archive action');
  check(await isArchived(db,id),'Workflow is not archived');
  const writes=[db.prepare('DELETE FROM hlp_workflow_archive WHERE workflow=?').bind(id)];
  check(await record(db,actor,id,'restore workflow',writes,{name:row.name}),'Workflow changed');
  return {id,archived:false};
}

// Archiving is reversible and never deletes execution history or versions.
// Ownership, folders and labels remain an owner-console operation.
export async function bulkWorkflow(env:any,me:MeResponse,input:Data) {
  const db=env.DB,actor=me.user.id;
  const op=String(input.op||'');
  const ids=Array.isArray(input.ids)?[...new Set(input.ids.filter((v:unknown)=>typeof v==='string'&&v))].slice(0,100):[];
  check(ids.length>=1&&ids.length<=100,'Select 1–100 workflows');
  const publishOps=['archive','restore','pause','resume'],organizeOps=['move','addLabels','removeLabels'];
  check(publishOps.includes(op)||organizeOps.includes(op),'Unknown bulk operation');
  if(organizeOps.includes(op)) permit(me.isRoot);
  const folder=trimmed(input.folder,64),labels=Array.isArray(input.labels)?input.labels.map((l:unknown)=>trimmed(l,40)).filter(Boolean):[];
  if(op==='move') check(folder.length>0,'Enter a folder name');
  if(['addLabels','removeLabels'].includes(op)) check(labels.length>0&&labels.length<=15,'Enter up to 15 labels');
  const rows:Data[]=[];
  for(const id of ids) rows.push(await requireAccess(db,me,id,publishOps.includes(op)?'publish':'edit'));
  if(op==='archive'||op==='restore') {
    let changed=0;
    for(const row of rows) {
      const archived=await isArchived(db,row.id);
      if((op==='archive')===archived) continue;
      const writes=op==='archive'?[db.prepare('INSERT INTO hlp_workflow_archive(workflow,actor,archived) VALUES(?,?,?)').bind(row.id,actor,new Date().toISOString()),
        db.prepare('UPDATE hlp_workflow SET enabled=0 WHERE id=?').bind(row.id)]:[db.prepare('DELETE FROM hlp_workflow_archive WHERE workflow=?').bind(row.id)];
      changed+=await record(db,actor,row.id,`${op} workflow`,[...writes],{bulk:true}) as number;
    }
    return {updated:changed};
  }
  if(op==='pause'||op==='resume') {
    let updated=0;
    for(const row of rows) {
      if(op==='pause'&&!row.enabled) continue;
      if(op==='resume'&&(row.enabled||!row.live)) continue;
      await command(env,actor,{action:op,id:row.id,revision:row.revision});updated++;
    }
    return {updated};
  }
  let updated=0;
  for(const row of rows) {
    const current:string[]=JSON.parse(row.labels||'[]'),before=new Set(current);
    const next=op==='move'?current:op==='addLabels'?[...new Set([...current,...labels])]:current.filter(l=>!labels.includes(l));
    if(op==='move'&&row.folder===folder) continue;
    if(op!=='move'&&next.length===current.length&&next.every((l:string)=>before.has(l))) continue;
    const write=op==='move'?db.prepare('UPDATE hlp_workflow SET folder=? WHERE id=?').bind(folder,row.id):
      db.prepare('UPDATE hlp_workflow SET labels=? WHERE id=?').bind(JSON.stringify(next),row.id);
    await record(db,actor,row.id,`bulk ${op} workflow`,[write],{bulk:true,folder:op==='move'?folder:undefined,labels:op==='move'?undefined:labels});
    updated++;
  }
  return {updated};
}

export async function facets(db:any,me?:MeResponse) {
  const scope=visibility(me);
  const where=scope.sql?`WHERE ${scope.sql}`:'';
  const rows=(await db.prepare(`SELECT w.folder,w.labels,
    EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id) archived
    FROM hlp_workflow w ${where}`).bind(...scope.binds).all()).results as Data[];
  const folders=new Map<string,{name:string;count:number;archived:number}>(),labels=new Map<string,{name:string;count:number}>();
  let archived=0;
  for(const row of rows) {
    const name=String(row.folder||'Unfiled'),bucket=folders.get(name)||{name,count:0,archived:0};
    bucket.count++;if(row.archived) {bucket.archived++;archived++;}
    folders.set(name,bucket);
    let list:string[]=[];try {list=JSON.parse(row.labels||'[]');}catch {list=[];}
    for(const label of list) labels.set(label,{name:label,count:(labels.get(label)?.count||0)+1});
  }
  return {total:rows.length,archived,folders:[...folders.values()].sort((a,b)=>a.name.localeCompare(b.name)),
    labels:[...labels.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name))};
}

export function diffGraphs(from:Graph,to:Graph) {
  const summary={nodesAdded:0,nodesRemoved:0,nodesChanged:0,edgesAdded:0,edgesRemoved:0,renamed:from.name!==to.name,accountChanged:(from.account||'')!==(to.account||'')};
  const clip=(value:unknown)=>{const text=JSON.stringify(value??null);return text.length>400?text.slice(0,400)+'…':text;};
  const before=new Map((from.nodes||[]).map((n:Step)=>[n.id,n])),after=new Map((to.nodes||[]).map((n:Step)=>[n.id,n]));
  const added=[...after.values()].filter(n=>!before.has(n.id)).map(n=>({id:n.id,kind:n.kind,label:n.label||''}));
  const removed=[...before.values()].filter(n=>!after.has(n.id)).map(n=>({id:n.id,kind:n.kind,label:n.label||''}));
  const changed:{id:string;kind:string;label:string;fields:{key:string;from:string;to:string}[]}[]=[];
  for(const [id,n] of after) {
    const old=before.get(id);if(!old) continue;
    const keys=new Set([...Object.keys(old),...Object.keys(n)]);
    const fields:[{key:string;from:string;to:string}]=[] as any;
    for(const key of [...keys].sort()) {
      if(key==='x'||key==='y') continue;
      const a=clip((old as Data)[key]),b=clip((n as Data)[key]);
      if(a!==b) fields.push({key,from:a,to:b});
    }
    if(fields.length) changed.push({id,kind:n.kind,label:n.label||'',fields});
  }
  const key=(e:Data)=>`${e.from}→${e.to}:${e.port}`;
  const eBefore=new Map((from.edges||[]).map((e:Data)=>[key(e),e])),eAfter=new Map((to.edges||[]).map((e:Data)=>[key(e),e]));
  const edgesAdded=[...eAfter.values()].filter(e=>!eBefore.has(key(e))).map(e=>({from:e.from,to:e.to,port:e.port}));
  const edgesRemoved=[...eBefore.values()].filter(e=>!eAfter.has(key(e))).map(e=>({from:e.from,to:e.to,port:e.port}));
  summary.nodesAdded=added.length;summary.nodesRemoved=removed.length;summary.nodesChanged=changed.length;
  summary.edgesAdded=edgesAdded.length;summary.edgesRemoved=edgesRemoved.length;
  return {summary,name:from.name===to.name?null:{from:from.name,to:to.name},
    account:(from.account||'')===(to.account||'')?null:{from:from.account||'',to:to.account||''},
    nodes:{added,removed,changed},edges:{added:edgesAdded,removed:edgesRemoved}};
}

export async function workflowDiff(db:any,id:string,q:Data) {
  const row=await db.prepare('SELECT * FROM hlp_workflow WHERE id=?').bind(id).first();
  check(row,'Workflow not found');
  const load=async (rev:number,label:string)=>{
    if(!rev) return {label,graph:JSON.parse(row.draft) as Graph};
    const v=await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(id,rev).first();
    check(v,'Unknown version');
    return {label:`v${rev}`,graph:JSON.parse(v.graph) as Graph};
  };
  let from,to;
  if(q.from||q.to) {
    from=await load(Number(q.from||row.live||row.revision),'earlier');
    to=await load(Number(q.to||0),`Draft v${row.revision}`);
  } else if(row.live) {
    from=await load(Number(row.live),`Live v${row.live}`);
    to=await load(0,`Draft v${row.revision}`);
  } else {
    const versions=(await db.prepare('SELECT revision FROM hlp_workflow_version WHERE workflow=? ORDER BY revision DESC LIMIT 2').bind(id).all()).results as Data[];
    if(versions.length>=2) {from=await load(Number(versions[1].revision),`v${versions[1].revision}`);to=await load(Number(versions[0].revision),`v${versions[0].revision}`);}
    else {from=await load(0,`Draft v${row.revision}`);to=await load(0,`Draft v${row.revision}`);}
  }
  return {from:from.label,to:to.label,...diffGraphs(from.graph,to.graph)};
}

export async function workflowDependencies(db:any,id:string) {
  const row=await db.prepare('SELECT id,name,draft,live,enabled FROM hlp_workflow WHERE id=?').bind(id).first();
  check(row,'Workflow not found');
  const children:Data[]=[];
  const current:Graph=JSON.parse(row.draft);
  for(const n of (current.nodes||[]).filter(n=>n.kind==='run_workflow')) {
    const target=await db.prepare('SELECT id,name,live,enabled FROM hlp_workflow WHERE id=?').bind(n.workflowId||'').first();
    const archived=target?await isArchived(db,target.id):false;
    children.push({id:n.workflowId||'',revision:n.revision||0,node:n.id,name:target?.name||'',missing:!target,archived,live:target?.live||0,enabled:target?.enabled||0});
  }
  const candidates=(await db.prepare(`SELECT w.id,w.name,w.draft,w.live,w.enabled FROM hlp_workflow w
    WHERE w.id<>? AND w.draft LIKE '%run_workflow%' ORDER BY w.name LIMIT 500`).bind(id).all()).results as Data[];
  const parents:Data[]=[];
  for(const c of candidates) {
    const scopes:string[]=[];
    const refs=(graph:Graph,scope:string)=>{const nodes=(graph.nodes||[]).filter(n=>n.kind==='run_workflow'&&n.workflowId===id);if(nodes.length) scopes.push(`${scope}:${nodes.map(n=>n.id).join(',')}`);};
    try {refs(JSON.parse(c.draft),'draft');} catch { /* ignore malformed draft */ }
    if(c.live) {
      const v=await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(c.id,c.live).first();
      if(v) try {refs(JSON.parse(v.graph),`live v${c.live}`);} catch { /* ignore malformed version */ }
    }
    if(scopes.length) parents.push({id:c.id,name:c.name,live:c.live,enabled:c.enabled,archived:await isArchived(db,c.id),scopes});
  }
  return {parents,children};
}


export async function renameFolder(env:any,actor:string,input:Data) {
  const from=trimmed(input.from,64),to=trimmed(input.to,64);
  check(from&&to&&from!==to,'Enter the existing and new folder names');
  check(await env.DB.prepare('SELECT 1 FROM hlp_workflow WHERE folder=? LIMIT 1').bind(from).first(),'Folder not found');
  const write=env.DB.prepare('UPDATE hlp_workflow SET folder=? WHERE folder=?').bind(to,from);
  const changed=await record(env.DB,actor,'folders','rename workflow folder',[write],{from,to});
  return {from,to,updated:changed};
}
