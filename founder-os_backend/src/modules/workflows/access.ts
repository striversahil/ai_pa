import type { MeResponse } from '../auth/types';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { record } from '../ap-flow/messaging/audit';
import type { Data,Graph } from './engine';
import { trigger } from './engine';

const rights=['view','edit','publish','run'];
type User=Pick<MeResponse,'isRoot'|'roles'|'user'>;
export function permit(ok:unknown):asserts ok {
  if(!ok) throw Object.assign(new Error('Workflow access denied'),{status:403});
}
export function permissions(me:User,row:Data):string[] {
  if(me.isRoot||row.ownerId===me.user.id) return rights;
  const grants=JSON.parse(row.grants);
  return rights.filter(p=>me.roles.some(role=>Object.hasOwn(grants,role)&&grants[role].includes(p)));
}
export function visibility(me?:User) {
  if(!me||me.isRoot) return {sql:'',binds:[]};
  return {sql:`(w.ownerId=? OR EXISTS (SELECT 1 FROM json_each(w.grants) g,json_each(g.value) p
    WHERE p.value='view' AND g.key IN (SELECT value FROM json_each(?))))`,binds:[me.user.id,JSON.stringify(me.roles)]};
}

export async function requireAccess(db:any,me:User,id:string,right:string,run=false) {
  const row=await db.prepare(`SELECT w.* FROM hlp_workflow w ${run?'JOIN hlp_workflow_run r ON r.workflow=w.id':''}
    WHERE ${run?'r':'w'}.id=?`).bind(id).first();
  permit(row&&permissions(me,row).includes(right));
  return row;
}

export function delegatedGraph(graph:Graph,original:Graph) {
  // A workflow grant does not grant connector credentials, subflows, unrelated
  // CRM sources or permission to change the source chosen by the owner.
  const source=trigger(original).source;
  permit(!graph.account&&trigger(graph)?.source===source&&graph.nodes.every(n=>
    !['ai','email','campaign','whatsapp','run_workflow','send_event'].includes(n.kind)
    &&(n.kind!=='search'||n.source===source)
    &&(n.kind!=='update'||n.target===source)));
}

export async function organize(db:any,actor:string,input:Data) {
  const {id,ownerId,grants,labels,folder,accessVersion}=input;
  const classification=input.classification===undefined?undefined:String(input.classification);
  if(classification!==undefined) check(['general-automation','task-automation','sla-policy','escalation-policy','notification-policy','event-resolution','sub-workflow'].includes(classification),'Choose a valid workflow classification');
  check(typeof ownerId==='string'&&typeof folder==='string'&&folder.length<=64&&Array.isArray(labels)&&labels.length<=15
    &&labels.every(s=>typeof s==='string'&&s.trim()&&s.length<=40),'Check folder and labels');
  check(grants&&typeof grants==='object'&&!Array.isArray(grants)&&Object.keys(grants).length<=50,'Invalid role grants');
  const roles=await db.prepare('SELECT key FROM auth_role').all();
  for(const [role,allowed] of Object.entries(grants)) {
    check(roles.results.some((r:Data)=>r.key===role)&&Array.isArray(allowed)&&allowed.includes('view')
      &&allowed.every(p=>rights.includes(p)),'Choose a valid role and include View');
  }
  if(ownerId) check(await db.prepare(`SELECT 1 FROM auth_user u WHERE u.id=? AND
    (u.isRoot=1 OR EXISTS(SELECT 1 FROM auth_user_role WHERE userId=u.id))`).bind(ownerId).first(),'Choose a workflow owner with a role');
  const values=[ownerId,folder.trim(),JSON.stringify([...new Set(labels.map(l=>l.trim()))]),JSON.stringify(grants)];
  const row=await db.prepare('SELECT * FROM hlp_workflow WHERE id=?').bind(id).first();
  check(row&&row.accessVersion===accessVersion,'Refresh workflow access');
  const nextClass=classification===undefined?(row.classification||''):classification;
  if([row.ownerId,row.folder,row.labels,row.grants,row.classification||''].every((v,i)=>v===(i===4?nextClass:values[i]))) return 0;
  if(Object.keys(grants).length||ownerId&&ownerId!==actor) {
    const graph=JSON.parse(row.draft);delegatedGraph(graph,graph);
    // The grant also exposes historical versions, traces and retry controls.
    const history=await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=?').bind(id).all();
    for(const v of history.results) delegatedGraph(JSON.parse(v.graph),graph);
  }
  const write=db.prepare(`UPDATE hlp_workflow SET ownerId=?,folder=?,labels=?,grants=?,classification=?,accessVersion=accessVersion+1
    WHERE id=? AND revision=? AND accessVersion=?`).bind(...values,nextClass,id,row.revision,accessVersion);
  check(await record(db,actor,id,'organize workflow',[write],{ownerId,folder,labels,grants,classification:nextClass}),'Refresh workflow access');
  return 1;
}
