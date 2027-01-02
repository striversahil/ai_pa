import { bindGatewayContext } from '../integrations/gateway';
import { isolated } from '../integrations/gateway/adapters/ap-flow';
import { record } from '../ap-flow/messaging/audit';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { trigger,type Data } from './engine';
import { advance, enrollPage } from './runner';
import { STARTED_ELSEWHERE } from './inputs';

/** Carry a run that was just started, approved or retried as far as it can go now,
 * with any sub-workflows. What is left (a real wait, or work past the time budget)
 * stays due for the minute cron. */
export async function drive(env:any,id:string,now:Date,budgetMs=15000) {
  const db=env.DB,end=Date.now()+budgetMs;
  bindGatewayContext({db,env});
  let top=id;
  for(let i=0;i<4;i++) {
    const row=await db.prepare('SELECT parentRunId FROM hlp_workflow_run WHERE id=?').bind(top).first();
    if(!row?.parentRunId) break;
    top=row.parentRunId;
  }
  for(let i=0;i<200&&Date.now()<end;i++) {
    const due=new Date(Math.max(+now,Date.now())).toISOString();
    const run=await db.prepare(`WITH RECURSIVE tree(id) AS (SELECT ? UNION SELECT r.id FROM hlp_workflow_run r JOIN tree ON r.parentRunId=tree.id)
      SELECT r.*,v.graph FROM hlp_workflow_run r JOIN tree ON tree.id=r.id JOIN hlp_workflow w ON w.id=r.workflow
      JOIN hlp_workflow_version v ON v.workflow=r.workflow AND v.revision=r.revision
      WHERE w.enabled=1 AND r.state='waiting' AND r.due<=? ORDER BY r.due LIMIT 1`).bind(top,due).first();
    if(!run) return;
    await advance(env,run,now);
  }
}

/** Staging has no cron. This does what the minute check would do for one workflow:
 * finds what its trigger matches since the last check (a schedule counts as due now)
 * and carries those runs on in the sandbox. */
export async function checkTrigger(env:any,actor:string,id:string,now:Date) {
  check(isolated(env),'Checking a trigger by hand works in the staging sandbox only');
  const db=env.DB,read=()=>db.prepare(`SELECT w.id,w.cursor,w.slot,w.live,v.graph FROM hlp_workflow w
    JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=w.live WHERE w.id=? AND w.enabled=1
    AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)`).bind(id).first();
  let w=await read();
  const t=w&&trigger(JSON.parse(w.graph));
  check(t&&!['manual','handover',...STARTED_ELSEWHERE].includes(t.mode),'Select a live workflow that starts by itself');
  await record(db,actor,id,'check trigger',[db.prepare("UPDATE hlp_workflow SET error='' WHERE id=?").bind(id)]);
  for(let i=0;i<20;i++) {
    const cursor=w.cursor;
    await enrollPage(db,w,now,t.mode==='schedule');
    w=await read();
    if(t.mode==='schedule'||!w||w.cursor===cursor) break;
  }
  const fresh=(await db.prepare(`SELECT id FROM hlp_workflow_run WHERE workflow=? AND state='waiting' AND node=? AND trace='[]'
    ORDER BY rowid LIMIT 40`).bind(id,t.id).all()).results;
  const end=Date.now()+15000;
  for(const run of fresh) if(Date.now()<end) await drive(env,run.id,now,end-Date.now());
  return {started:fresh.length,runId:fresh[0]?.id};
}

/** Minute-cron scheduler: enroll candidates, then proceed due executions with
 * bounded per-record parallelism and round-robin fairness across workflows. */
export async function processWorkflows(env:any,now:Date) {
  if(isolated(env)) return 0;
  const db=env.DB;
  bindGatewayContext({db,env});
  const flows=await db.prepare(`SELECT w.id,w.cursor,w.slot,w.live,v.graph FROM hlp_workflow w
    JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=w.live WHERE w.enabled=1
    AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)`).all();
  if(!flows.results.length) return 0;
  await db.prepare(`UPDATE hlp_workflow_run SET state='stopped',reason='Approval timed out',stamp=?
    WHERE state='approval' AND json_extract(vars,'$.__approval.expires')<=?`).bind(now.toISOString(),now.toISOString()).run();
  let count=0;
  for(const w of flows.results) {
    try { count+=await enrollPage(db,w,now); }
    catch(e:any) { await db.prepare('UPDATE hlp_workflow SET error=? WHERE id=?').bind(String(e.message).slice(0,180),w.id).run(); }
  }
  await db.prepare(`UPDATE hlp_workflow_run SET state='uncertain',reason='Interrupted execution; review before resending'
    WHERE state='running' AND stamp<?`).bind(new Date(now.getTime()-900000).toISOString()).run();
  // A moved-up deadline or closed task must wake the pinned SLA even when
  // the original reminder is days away. Relative clocks ignore dueAt edits.
  // Round-robin across workflows by due rank so one busy workflow cannot
  // starve every other flow's due work. Single-workflow throughput stays 40.
  const jobs=await db.prepare(`SELECT * FROM (
      SELECT r.rowid rowPos,r.*,v.graph,ROW_NUMBER() OVER (
        PARTITION BY r.workflow
        ORDER BY (json_extract(r.vars,'$.__watch') IS NOT NULL) DESC,r.due,r.rowid
      ) laneRank
      FROM hlp_workflow_run r JOIN hlp_workflow w ON w.id=r.workflow
      JOIN hlp_workflow_version v ON v.workflow=r.workflow AND v.revision=r.revision
      WHERE w.enabled=1 AND r.state='waiting' AND (r.due<=? OR (
        json_extract(r.vars,'$.__watch') IS NOT NULL AND (
          (json_extract(r.vars,'$.__watch.reopen') IS NOT NULL AND EXISTS (
            SELECT 1 FROM core_action a WHERE a.id=r.ref AND a.status IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','BLOCKED')))
          OR (json_extract(r.vars,'$.__watch.reopen') IS NULL AND NOT EXISTS (
            SELECT 1 FROM core_action a WHERE a.id=r.ref AND a.status IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','BLOCKED')
            AND a.status=coalesce(json_extract(r.vars,'$.__watch.status'),a.status)
            AND coalesce(a.assigneeId,'')=coalesce(json_extract(r.vars,'$.__watch.owner'),'')
            AND (json_extract(r.vars,'$.__watch.relative') OR coalesce(a.dueAt,'')=json_extract(r.vars,'$.__watch.dueAt'))
          ))
        )))
    ) WHERE laneRank<=40
    ORDER BY (json_extract(vars,'$.__watch') IS NOT NULL) DESC,laneRank,due,rowPos LIMIT 40`).bind(now.toISOString()).all();
  // Parallelize across records, not competing writes to the same record.
  const lanes=new Map<string,Data[]>();
  for(const r of jobs.results) {
    if(!lanes.has(r.ref)) lanes.set(r.ref,[]);
    lanes.get(r.ref)!.push(r);
  }
  const work=[...lanes.values()];
  for(let i=0;i<work.length;i+=4) {
    await Promise.all(work.slice(i,i+4).map(async lane=>{
      for(const r of lane) await advance(env,r,now);
    }));
  }
  return count+jobs.results.length;
}
