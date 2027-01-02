import { notifyAndBroadcast,type NotifyItem } from '../ops/notify';
import { slaPlan } from './steps';
import type { Data,Step } from './engine';
import { calendarData } from './calendar';
import { resolveRecipient } from './people';
import { record } from '../ap-flow/messaging/audit';

// The locked notification writer creates its own IDs. Reserve before calling
// it; an interrupted submit must be reconciled, never automatically repeated.
export async function notifyOnce(env:any,key:string,item:NotifyItem,runId='') {
  const db=env.DB,stamp=new Date().toISOString();
  const [claim]=await db.batch([
    db.prepare(`INSERT OR IGNORE INTO hlp_workflow_delivery(token,state,stamp) VALUES (?,'reserved',?)`).bind(key,stamp),
    db.prepare(`INSERT OR IGNORE INTO hlp_workflow_receipt(token,item,runId) VALUES(?,?,?)`).bind(key,JSON.stringify(item),runId),
  ]);
  if(!claim.meta.changes) {
    const prior=await db.prepare('SELECT state,stamp FROM hlp_workflow_delivery WHERE token=?').bind(key).first();
    if(prior?.state==='sent') return 0;
    // Reconciliation: if the reserved notification provably exists, mark the
    // reservation sent instead of resending. Never resend an unproven deliver.
    const receipt=await db.prepare('SELECT item FROM hlp_workflow_receipt WHERE token=?').bind(key).first();
    const saved=receipt?.item?JSON.parse(receipt.item):item;
    const proof=await db.prepare(`SELECT n.id FROM core_notification n WHERE n.employeeId=?
      AND n.title=substr(?,1,200) AND n.body=substr(coalesce(?,''),1,1000)
      AND coalesce(n.actionId,'')=? AND coalesce(n.entityId,'')=? AND julianday(n.createdAt)>=julianday(?) LIMIT 1`)
      .bind(saved.employeeId,saved.title||'',saved.body||'',saved.actionId||'',
        saved.entityId||saved.actionId||'',prior?.stamp||stamp).first().catch(()=>null);
    if(proof) {
      await db.batch([
        db.prepare(`UPDATE hlp_workflow_delivery SET state='sent' WHERE token=? AND state='reserved'`).bind(key),
        db.prepare(`UPDATE hlp_workflow_receipt SET notificationId=?,note='Reconciled existing notification' WHERE token=? AND notificationId IS NULL`).bind(proof.id,key),
      ]);
      return 0;
    }
    throw new Error('Notification already reserved; review delivery before retrying');
  }
  if(!await notifyAndBroadcast(env,[item])) throw new Error('Unconfirmed notification; review delivery');
  await db.prepare(`UPDATE hlp_workflow_delivery SET state='sent' WHERE token=?`).bind(key).run();
  return 1;
}

export async function advanceSla(env:any,n:Step,data:Data,now:Date,vars:Data,run:Data) {
  const key=`__sla.${n.id}`;
  const state=vars[key]??={original:data.assigneeId,pausedMs:0};
  const open=['OPEN','ACKNOWLEDGED','IN_PROGRESS','BLOCKED'].includes(String(data.status));
  // A reopened task starts a fresh clock when the workflow asks for it; old
  // reminder/breach tokens and acknowledgements never carry across cycles.
  if(n.reopen&&open&&state.closedAt) {
    delete state.closedAt;delete state.calendar;delete state.pausedAt;
    state.clockStart=now.toISOString();state.pausedMs=0;state.done=[];state.reopened=true;
  }
  if(n.pauseBlocked&&data.status==='BLOCKED') {
    state.pausedAt??=+now;
    return {output:{...state,status:'paused'},message:'Clock paused · blocked',wake:new Date(+now+86400000).toISOString()};
  }
  if(state.pausedAt) {state.pausedMs+=+now-state.pausedAt;delete state.pausedAt;}
  if(state.owner&&state.owner!==data.assigneeId&&n.resetAssignment) {
    state.clockStart=now.toISOString();state.done=[];state.pausedMs=0;delete state.calendar;
  }
  state.owner=data.assigneeId;
  const input={...data,clockStart:state.clockStart,pausedMs:state.pausedMs};
  if(!state.calendar&&n.clock&&n.clock!=='continuous') Object.assign(state,await calendarData(env.DB,n,input));
  const plan=slaPlan(n,{...input,calendar:state.calendar});
  const done:string[]=state.due===plan.due?state.done:[];
  Object.assign(state,{due:plan.due,ackDue:plan.ackDue,done});
  const ackEvent=plan.ackDue?await env.DB.prepare(`SELECT 1 FROM core_action_event WHERE actionId=? AND eventType='acknowledged' LIMIT 1`).bind(data.id).first().catch(()=>null):null;
  const ackState=!plan.ackDue?'not_configured':ackEvent?'met':data.status!=='OPEN'?'closed':now.toISOString()<=plan.ackDue?'running':'breached';
  const completionState=!plan.due?'not_configured':!['OPEN','ACKNOWLEDGED','IN_PROGRESS','BLOCKED'].includes(String(data.status))?'closed':now.toISOString()<=plan.due?'running':done.includes('breach')?'breached':'due';
  const clocks={acknowledgement:{due:plan.ackDue||'',state:ackState},completion:{due:plan.due||'',state:completionState}};
  const output={...plan,done,clocks,ackState,completionState};
  vars.__policy={...output,owner:data.assigneeId,original:state.original};
  if(!plan.due&&n.reopen) {
    state.closedAt=now.toISOString();
    return {output:{...output,reopened:false},message:'Task closed · waiting for reopening',wake:'9999-12-31T00:00:00.000Z'};
  }
  const next=plan.alerts.find(a=>!done.includes(a.stage));
  if(!next) return {output:state.reopened?{...output,reopened:true}:output,message:plan.due?'Escalation complete':'Task closed · alerts cancelled'};
  if(next.at>now.toISOString()) return {output,message:`${next.stage} scheduled ${next.at}`,wake:next.at};
  if(next.stage==='reminder'&&plan.due<=now.toISOString()) {
    done.push(next.stage);
    return {output,message:'Skipped late reminder',wake:now.toISOString()};
  }
  if(['acknowledgement','escalation','head'].includes(next.stage)) {
    next.employee=await resolveRecipient(env,next.stage==='head'?{...n,recipient:'head'}:n,data,run);
  }
  if(!next.employee||!await env.DB.prepare('SELECT 1 FROM HumanResourcesMember WHERE id=? AND active=1 AND deleted=0').bind(next.employee).first())
    throw new Error(`No active ${next.stage} recipient`);
  const fresh=await env.DB.prepare('SELECT status,assigneeId,dueAt FROM core_action WHERE id=?').bind(data.id).first();
  if(!fresh||fresh.status!==data.status||fresh.assigneeId!==data.assigneeId||fresh.dueAt!==data.dueAt)
    return {output,message:'Task changed · recheck before delivery',wake:now.toISOString()};
  const ack=next.stage==='acknowledgement',due=ack?plan.ackDue:plan.due;
  const token=JSON.stringify(['sla',data.id,due,next.stage,next.employee]);
  if(['acknowledgement','escalation','head'].includes(next.stage)) {
    const clock=ack?'acknowledgement':'completion',stage=next.stage==='head'?2:1;
    const id=JSON.stringify([data.id,due,clock]);
    const write=env.DB.prepare(`INSERT INTO hlp_workflow_intervention
      (id,runId,taskId,workflow,revision,clock,originalOwner,assignee,stage,due,opened,updated)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      stage=excluded.stage,assignee=excluded.assignee,updated=excluded.updated
      WHERE resolved='' AND stage<excluded.stage`).bind(id,run.id,data.id,run.workflow,run.revision,clock,
        state.original||'',next.employee,stage,due,now.toISOString(),now.toISOString());
    await record(env.DB,'',data.id,'workflow intervention',[write],{clock,stage,run:run.id,employee:next.employee});
    const intervention=await env.DB.prepare('SELECT resolved,stage,assignee,opened FROM hlp_workflow_intervention WHERE id=?').bind(id).first();
    await env.DB.prepare(`INSERT OR IGNORE INTO hlp_workflow_intervention_history(id,intervention,taskId,workflow,actor,event,fromAssignee,toAssignee,note,createdAt)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM hlp_workflow_intervention_history WHERE intervention=? AND event=? AND toAssignee=?)`)
      .bind(`${id}:open:${stage}`,id,data.id,run.workflow,'workflow',`stage-${stage}-opened`,state.original||'',next.employee,next.stage,now.toISOString(),id,`stage-${stage}-opened`,next.employee).run().catch(()=>undefined);
    if(intervention.resolved||intervention.stage!==stage||intervention.assignee!==next.employee) {
      done.push(next.stage);
      return {output,message:'Intervention already handled',wake:now.toISOString()};
    }
  }
  const sent=await notifyOnce(env,token,{employeeId:next.employee,title:`SLA ${next.stage}`,body:next.body,
    actionId:data.id,entityType:'core_action',entityId:data.id},run.id);
  done.push(next.stage);
  return {output,message:`${next.stage} · ${sent?'sent':'already delivered'} · ${next.body}`,wake:plan.alerts.find(a=>!done.includes(a.stage))?.at};
}
