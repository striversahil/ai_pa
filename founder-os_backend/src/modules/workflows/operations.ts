import { pagedQuery,searchClause,type PageRequest } from '../../shared/paging';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { record } from '../ap-flow/messaging/audit';
import { coverageKpi } from '../ops/api';
import type { Data } from './engine';

export async function health(db:any,now=new Date()) {
  const stamp=now.toISOString(),soon=new Date(+now+3600000).toISOString(),stale=new Date(+now-900000).toISOString();
  const [jobs,delivery,issues,coverage]=await Promise.all([
    db.prepare(`SELECT count(*) runs,sum(state='complete') complete,sum(state IN ('held','uncertain')) failed,
      sum(state='approval') approvals,sum(state='waiting' AND due<=? AND w.enabled=1) backlog,
      min(CASE WHEN state='waiting' AND due<=? AND w.enabled=1 THEN due END) oldest,
      sum(state='waiting') waiting,sum(state='paused') paused,
      sum(state='waiting' AND EXISTS (SELECT 1 FROM json_each(r.vars) j WHERE j.key LIKE '__retry.%')) retrying,
      sum(state='running' AND r.stamp<?) stalled,
      sum(state='waiting' AND json_extract(vars,'$.__watch') IS NOT NULL) clocks,
      sum(json_extract(vars,'$.__policy.done') LIKE '%breach%') breached,
      sum(json_extract(vars,'$.__policy.done') LIKE '%acknowledgement%') missedAck,
      sum(json_extract(vars,'$.__policy.due') BETWEEN ? AND ? AND state='waiting') dueSoon,
      (SELECT COUNT(*) FROM hlp_workflow w2 WHERE w2.enabled=1 AND w2.live IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w2.id)) activeWorkflows,
      max(CASE WHEN state='complete' THEN stamp END) lastSuccess
      FROM hlp_workflow_run r JOIN hlp_workflow w ON r.workflow=w.id`).bind(stamp,stamp,stale,stamp,soon).first(),
    db.prepare("SELECT count(*) outstanding FROM hlp_workflow_delivery WHERE state='reserved'").first(),
    db.prepare("SELECT count(*) interventions FROM hlp_workflow_intervention WHERE resolved=''").first(),
    coverageKpi(db),
  ]);
  return {...jobs,...delivery,...issues,coverage:coverage.coveragePercent,unclassified:coverage.queued.rows};
}

export function reviewPage(db:any,q:Data,req:PageRequest) {
  const delivery=q.kind==='deliveries';
  const filter=searchClause(delivery?['d.token','r.item']:['i.taskId','i.assignee','i.clock','i.originalOwner','w.name'],req.q);
  return pagedQuery(db,{
    from:delivery?'hlp_workflow_delivery d LEFT JOIN hlp_workflow_receipt r ON d.token=r.token':
      'hlp_workflow_intervention i JOIN hlp_workflow w ON w.id=i.workflow',
    select:delivery?'d.token id,d.state,d.stamp,r.item,r.runId':'i.*,w.name',
    where:[filter.sql,delivery?"d.state='reserved'":q.closed?"i.resolved!=''":"i.resolved=''"],
    binds:filter.binds,orderBy:delivery?'d.stamp,d.token':'i.updated DESC,i.id',
  },req);
}

export async function resolveIssue(db:any,actor:string,input:Data) {
  const {id,action,notificationId}=input, note=String(input.note||'').trim(),stamp=new Date().toISOString();
  check(note.length>=4&&note.length<=500,'Record the corrective action');
  const writes:any[]=[];
  if(action==='intervene') {
    const assignee=input.employee;
    if(assignee) {
      check(await db.prepare('SELECT id FROM HumanResourcesMember WHERE id=? AND active=1 AND deleted=0').bind(assignee).first(),'Choose an active employee');
      const current=await db.prepare('SELECT taskId,workflow,assignee FROM hlp_workflow_intervention WHERE id=?').bind(id).first().catch(()=>null);
      writes.push(db.prepare(`UPDATE hlp_workflow_intervention SET assignee=?,updated=?,actor=?
        WHERE id=? AND updated=? AND resolved=''`).bind(assignee,stamp,actor,id,input.updated));
      if(current) writes.push(db.prepare(`INSERT INTO hlp_workflow_intervention_history(id,intervention,taskId,workflow,actor,event,fromAssignee,toAssignee,note,createdAt)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(`${id}:assign:${stamp}:${Math.random().toString(36).slice(2)}`,id,current.taskId,current.workflow,actor,'reassigned',current.assignee||'',assignee,note,stamp));
    } else {
      const current=await db.prepare('SELECT taskId,workflow,assignee FROM hlp_workflow_intervention WHERE id=?').bind(id).first().catch(()=>null);
      writes.push(db.prepare(`UPDATE hlp_workflow_intervention SET resolved=?,updated=?,resolution=?,actor=?
        WHERE id=? AND updated=? AND resolved=''`).bind(stamp,stamp,note,actor,id,input.updated));
      if(current) writes.push(db.prepare(`INSERT INTO hlp_workflow_intervention_history(id,intervention,taskId,workflow,actor,event,fromAssignee,toAssignee,note,createdAt)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(`${id}:resolve:${stamp}:${Math.random().toString(36).slice(2)}`,id,current.taskId,current.workflow,actor,'resolved',current.assignee||'',current.assignee||'',note,stamp));
    }
  } else if(action==='reconcile') {
    // A receipt is proof of an existing delivery, never permission to send again.
    const match=await db.prepare(`SELECT d.token FROM hlp_workflow_delivery d JOIN hlp_workflow_receipt r ON d.token=r.token
      JOIN core_notification n ON n.id=? WHERE d.token=? AND d.state='reserved'
      AND n.employeeId=json_extract(r.item,'$.employeeId') AND n.title=substr(json_extract(r.item,'$.title'),1,200)
      AND n.body=substr(coalesce(json_extract(r.item,'$.body'),''),1,1000)
      AND coalesce(n.actionId,'')=coalesce(json_extract(r.item,'$.actionId'),'')
      AND coalesce(n.entityId,'')=coalesce(json_extract(r.item,'$.entityId'),'')
      AND julianday(n.createdAt)>=julianday(d.stamp)`).bind(notificationId,id).first();
    check(match,'No matching notification receipt for this reservation');
    writes.push(db.prepare(`UPDATE hlp_workflow_receipt SET notificationId=?,note=? WHERE token=? AND notificationId IS NULL`).bind(notificationId,note,id),
      db.prepare(`UPDATE hlp_workflow_delivery SET state='sent' WHERE token=? AND state='reserved'`).bind(id));
  } else {
    check(action==='closeUncertain','Unknown review operation');
    writes.push(db.prepare(`UPDATE hlp_workflow_run SET state='stopped',reason=?,stamp=? WHERE id=? AND state='uncertain' AND stamp=?`)
      .bind(note,stamp,id,input.stamp));
  }
  check(await record(db,actor,id,action,writes,{note,employee:input.employee,notificationId}),'Review changed. Refresh.');
}

export async function saveCase(db:any,actor:string,input:Data) {
  const name=String(input.name||'').trim(),sample=JSON.stringify(input.sample??{});
  check(name&&name.length<=80&&sample.length<=50000,'Name your test · maximum 50 KB');
  const write=input.action==='removeCase'?db.prepare('DELETE FROM hlp_workflow_case WHERE workflow=? AND actor=? AND name=?').bind(input.id,actor,name):
    db.prepare(`INSERT INTO hlp_workflow_case(workflow,actor,name,sample,updated) VALUES(?,?,?,?,?)
      ON CONFLICT(workflow,actor,name) DO UPDATE SET sample=excluded.sample,updated=excluded.updated`)
      .bind(input.id,actor,name,sample,new Date().toISOString());
  return record(db,actor,input.id,input.action,[write],{name});
}

export function traceJson(value:Data) {
  const text=JSON.stringify(value);
  if(text.length<=50000) return text;
  return JSON.stringify({truncated:true,characters:text.length,preview:text.slice(0,48000)});
}
