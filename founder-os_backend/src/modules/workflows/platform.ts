import type { MeResponse } from '../auth/types';
import type { PageRequest } from '../../shared/paging';
import { command,details,library,page } from './service';
import { inventory,migrateRule } from './ops';
import { delegatedGraph,organize,permit,requireAccess,visibility } from './access';
import { previewRecords } from './records';
import { analytics } from './analytics';
import { isolated } from '../integrations/gateway/adapters/ap-flow';
import type { Data } from './engine';

export async function readPlatform(env:any,me:MeResponse,q:Data,req:PageRequest) {
  const db=env.DB,kind=q.kind||'flows';
  if(['flows','scheduled','runs'].includes(kind)) return page(db,req,kind,me,q);
  if(kind==='detail') {
    await requireAccess(db,me,q.id,'view');
    return details(db,q.id,q.revision);
  }
  if(kind==='library') {
    if(!me.isRoot) {
      const scope=visibility(me);
      const allowed=await db.prepare(`SELECT 1 FROM hlp_workflow w WHERE ${scope.sql} LIMIT 1`).bind(...scope.binds).first();
      if(!allowed) return {root:false,empty:true};
    }
    const lib=await library(env);
    if(!me.isRoot) return {...lib,root:false,workflows:[]};
    const [roles,owners]=await Promise.all([
      db.prepare('SELECT key,label FROM auth_role ORDER BY label').all(),
      db.prepare(`SELECT id,name,email FROM auth_user u WHERE isRoot=1 OR EXISTS
        (SELECT 1 FROM auth_user_role WHERE userId=u.id) ORDER BY name`).all(),
    ]);
    return {...lib,root:true,roles:roles.results,owners:owners.results};
  }
  permit(me.isRoot);
  if(kind==='records') return previewRecords(db,q.source,req);
  if(kind==='inventory') return {...await inventory(db,req,new Date()),sandbox:isolated(env)};
  if(kind==='analytics') return analytics(db,q.workflow||'',Number(q.days||30));
  throw Object.assign(new Error('Unknown workflow query'),{status:400});
}

export async function operate(env:any,me:MeResponse,input:Data) {
  const {id,action}=input,db=env.DB,actor=me.user.id;
  permit(!me.actingAs||action==='test');
  if(me.isRoot&&action==='save'&&id) {
    const shared=await db.prepare(`SELECT draft FROM hlp_workflow WHERE id=? AND
      (grants!='{}' OR (ownerId!='' AND ownerId!=?))`).bind(id,actor).first();
    if(shared) delegatedGraph(input.graph,JSON.parse(shared.draft));
  }
  if(!me.isRoot) {
    const run=['retry','suspend','cancel'].includes(action);
    const right=run||action==='manual'?'run':['pause','resume','publish'].includes(action)?'publish':
      action==='save'?'edit':action==='test'?'view':'';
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
  if(['shadow','editRoute','publishRoute','cutover','rollback'].includes(action)) return migrateRule(env,actor,input,new Date());
  return command(env,actor,input);
}
