import { notifyAndBroadcast,type NotifyItem } from '../ops/notify';
import { slaPlan } from './steps';
import type { Data,Step } from './engine';

// The locked notification writer creates its own IDs. Reserve before calling
// it; an interrupted submit must be reconciled, never automatically repeated.
export async function notifyOnce(env:any,key:string,item:NotifyItem) {
  const db=env.DB,stamp=new Date().toISOString();
  const claim=await db.prepare(`INSERT OR IGNORE INTO hlp_workflow_delivery(token,state,stamp) VALUES (?,'reserved',?)`).bind(key,stamp).run();
  if(!claim.meta.changes) {
    const prior=await db.prepare('SELECT state FROM hlp_workflow_delivery WHERE token=?').bind(key).first();
    if(prior?.state==='sent') return 0;
    throw new Error('Notification already reserved; review delivery before retrying');
  }
  if(!await notifyAndBroadcast(env,[item])) throw new Error('Unconfirmed notification; review delivery');
  await db.prepare(`UPDATE hlp_workflow_delivery SET state='sent' WHERE token=?`).bind(key).run();
  return 1;
}

export async function advanceSla(env:any,n:Step,data:Data,now:Date,vars:Data) {
  const plan=slaPlan(n,data);
  const key=`__sla.${n.id}`;
  const done:string[]=vars[key]?.due===plan.due?vars[key].done:[];
  vars[key]={due:plan.due,done};
  const output={due:plan.due,done};
  const next=plan.alerts.find(a=>!done.includes(a.stage));
  if(!next) return {output,message:plan.due?'Escalation complete':'Task closed · alerts cancelled'};
  if(next.at>now.toISOString()) return {output,message:`${next.stage} scheduled ${next.at}`,wake:next.at};
  if(next.stage==='reminder'&&plan.due<=now.toISOString()) {
    done.push(next.stage);
    return {output,message:'Skipped late reminder',wake:now.toISOString()};
  }
  if(!next.employee||!await env.DB.prepare('SELECT 1 FROM HumanResourcesMember WHERE id=? AND active=1 AND deleted=0').bind(next.employee).first())
    throw new Error(`No active ${next.stage} recipient`);
  const token=JSON.stringify(['sla',data.id,plan.due,next.stage,next.employee]);
  const sent=await notifyOnce(env,token,{employeeId:next.employee,title:`SLA ${next.stage}`,body:next.body,
    actionId:data.id,entityType:'core_action',entityId:data.id});
  done.push(next.stage);
  return {output,message:`${next.stage} · ${sent?'sent':'already delivered'} · ${next.body}`,wake:plan.alerts[done.length]?.at};
}
