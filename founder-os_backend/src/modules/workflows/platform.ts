import type { MeResponse } from '../auth/types';
import type { PageRequest } from '../../shared/paging';
import { command,details,library,page } from './service';
import { inventory,migrateRule } from './ops';
import { delegatedGraph,organize,permit,requireAccess,visibility } from './access';
import { previewRecords } from './records';
import { analytics } from './analytics';
import { isolated } from '../integrations/gateway/adapters/ap-flow';
import type { Data,RunEvent } from './engine';
import { health,reviewPage,resolveIssue,saveCase } from './operations';
import { archiveWorkflow,bulkWorkflow,facets,renameFolder,workflowDependencies,workflowDiff } from './organization';
import { convertRule } from './ops-convert';
import { checkTrigger,drive } from './scheduler';
import { stageValues } from './stage-moves';
import { changeHook,hookView } from './hooks';
import { sendByHand } from './custom-events';

export async function readPlatform(env:any,me:MeResponse,q:Data,req:PageRequest) {
  const db=env.DB,kind=q.kind||'flows';
  if(['flows','scheduled','runs'].includes(kind)) return page(db,req,kind,me,q);
  if(kind==='detail') {
    await requireAccess(db,me,q.id,'view');
    return details(db,q.id,q.revision);
  }
  if(kind==='cases') {
    await requireAccess(db,me,q.id,'view');
    return (await db.prepare('SELECT name,sample FROM hlp_workflow_case WHERE workflow=? AND actor=? ORDER BY updated DESC').bind(q.id,me.user.id).all()).results;
  }
  if(kind==='folders') return facets(db,me);
  if(kind==='diff') {
    await requireAccess(db,me,q.id,'view');
    return workflowDiff(db,q.id,q);
  }
  if(kind==='dependencies') {
    await requireAccess(db,me,q.id,'view');
    return workflowDependencies(db,q.id);
  }
  if(kind==='library') {
    if(!me.isRoot) {
      const scope=visibility(me);
      const allowed=await db.prepare(`SELECT 1 FROM hlp_workflow w WHERE ${scope.sql} LIMIT 1`).bind(...scope.binds).first();
      if(!allowed) return {root:false,empty:true};
    }
    const lib=await library(env);
    if(!me.isRoot) return {...lib,root:false,workflows:[]};
    const [roles,owners,accounts]=await Promise.all([
      db.prepare('SELECT key,label FROM auth_role ORDER BY label').all(),
      db.prepare(`SELECT id,name,email FROM auth_user u WHERE isRoot=1 OR EXISTS
        (SELECT 1 FROM auth_user_role WHERE userId=u.id) ORDER BY name`).all(),
      db.prepare("SELECT instanceKey FROM hlp_integration_instance WHERE provider='ap_flow' AND enabled=1 ORDER BY instanceKey").all(),
    ]);
    return {...lib,root:true,roles:roles.results,owners:owners.results,accounts:accounts.results.map((a:Data)=>a.instanceKey)};
  }
  permit(me.isRoot);
  if(kind==='health') return health(db);
  if(['interventions','deliveries'].includes(kind)) return reviewPage(db,q,req);
  if(kind==='hook') return hookView(env,String(q.id),new Date());
  if(kind==='stageValues') return stageValues(db,String(q.source),String(q.field));
  if(kind==='records') return previewRecords(db,q.source,req);
  if(kind==='inventory') return {...await inventory(db,req,new Date()),sandbox:isolated(env)};
  if(kind==='analytics') return analytics(db,q.workflow||'',Number(q.days||30));
  throw Object.assign(new Error('Unknown workflow query'),{status:400});
}

export async function operate(env:any,me:MeResponse,input:Data,emit?:(event:RunEvent)=>void) {
  const {id,action}=input,db=env.DB,actor=me.user.id;
  permit(!me.actingAs||action==='test');
  if(['saveCase','removeCase'].includes(action)) {
    await requireAccess(db,me,id,'view');return saveCase(db,actor,input);
  }
  if(['intervene','reconcile','closeUncertain'].includes(action)) {
    permit(me.isRoot);return resolveIssue(db,actor,input);
  }
  if(action==='hook') { permit(me.isRoot);return changeHook(env,actor,input,new Date()); }
  if(action==='sendEvent') {
    permit(me.isRoot);
    const {runIds,...sent}=await sendByHand(env,actor,input,new Date()),end=Date.now()+15000;
    for(const run of runIds) if(Date.now()<end) await drive(env,run,new Date(),end-Date.now())
      .catch(e=>console.error('[workflow] run not carried on:',String(e?.message||e).slice(0,160)));
    return sent;
  }
  if(action==='bulk') return bulkWorkflow(env,me,input);
  if(me.isRoot&&action==='save'&&id) {
    const shared=await db.prepare(`SELECT draft FROM hlp_workflow WHERE id=? AND
      (grants!='{}' OR (ownerId!='' AND ownerId!=?))`).bind(id,actor).first();
    if(shared) delegatedGraph(input.graph,JSON.parse(shared.draft));
  }
  if(!me.isRoot) {
    const run=['retry','suspend','cancel'].includes(action);
    const right=run||['manual','checkTrigger'].includes(action)?'run':['pause','resume','publish','archive','restore'].includes(action)?'publish':
      action==='save'?'edit':['test','validate'].includes(action)?'view':'';
    permit(right&&typeof id==='string'&&id);
    const row=await requireAccess(db,me,id,right,run);
    const original=JSON.parse(row.draft);
    delegatedGraph(original,original);
    if(action==='test'||action==='save') {
      permit(!input.ref);
      delegatedGraph(input.graph,original);
    }
    if(row.live&&right!=='view') {
      const published=await details(db,row.id,String(row.live));
      delegatedGraph(published.graph,original);
    }
  }
  if(action==='organize') return organize(db,actor,input);
  if(action==='renameFolder') { permit(me.isRoot); return renameFolder(env,actor,input); }
  if(action==='duplicate') {
    const row=await requireAccess(db,me,id,'view');
    const name=String(row.name||'Workflow').slice(0,100)+' · copy';
    const graph={...JSON.parse(row.draft),name};
    if(!me.isRoot) delegatedGraph(graph,graph);
    return command(env,actor,{action:'save',graph},new Date());
  }
  if(['archive','restore'].includes(action)) return archiveWorkflow(db,actor,input);
  if(['shadow','editRoute','publishRoute','cutover','rollback'].includes(action)) return migrateRule(env,actor,input,new Date());
  if(action==='checkTrigger') return checkTrigger(env,actor,id,new Date());
  if(action==='convert') return convertRule(env,actor,input,new Date());
  const result=await command(env,actor,input,new Date(),emit);
  // The start is saved; if carrying it on fails here, the minute cron picks it up.
  if(['manual','approve','retry'].includes(action)) await drive(env,(result as Data|undefined)?.runId||id,new Date())
    .catch(e=>console.error('[workflow] run not carried on:',String(e?.message||e).slice(0,160)));
  return result;
}
