import { bindGatewayContext } from '../integrations/gateway';
import { isolated } from '../integrations/gateway/adapters/ap-flow';
import { kolkataDayString } from '../../shared/ist-time';
import { record } from '../ap-flow/messaging/audit';
import { actions,decide,eligible,nextSlot,trigger,type Data,type Graph,type Trace } from './engine';
import { candidates,changedField,current } from './records';
import { prepareAction } from './actions';

export function enrollment(db:any,w:Data,ref:string,occurrence:string,started:string) {
  const t=trigger(JSON.parse(w.graph));
  return db.prepare(`INSERT OR IGNORE INTO hlp_workflow_run(id,workflow,revision,ref,occurrence,node,state,due,stamp,started)
    SELECT ?,?,?,?,?,?,'waiting',?,?,? WHERE EXISTS (SELECT 1 FROM hlp_workflow WHERE id=? AND enabled=1 AND live=?)`)
    .bind(crypto.randomUUID(),w.id,w.live,ref,t.once?'once':occurrence,t.id,started,started,started,w.id,w.live);
}

async function enrollPage(db:any,w:Data,now:Date) {
  const t=trigger(JSON.parse(w.graph));
  const scheduled=t.mode==='schedule';
  if(t.mode==='manual'||scheduled&&w.slot>now.toISOString()) return 0;
  const page=await candidates(db,t,w.cursor,40);
  if(!scheduled&&!page.length) return 0;
  const writes:any[]=[];
  for(const item of page) {
    if(!item.ref) continue;
    if(t.mode==='changed'&&!(t.includeCreated&&item.action==='created')&&!JSON.parse(item.changesJson||'{}')[changedField(t.source,t.field)]) continue;
    const started=scheduled?w.slot:item.createdAt;
    if(scheduled||t.once) {
      const row=await current(db,t,item.ref,started,now);
      if(!row||!eligible(t,row,now)) continue;
    }
    writes.push(enrollment(db,w,item.ref,scheduled?w.slot:item.eventId,started));
  }
  const done=scheduled&&page.length<40;
  const slot=done?nextSlot(t,now):w.slot;
  writes.push(db.prepare(`UPDATE hlp_workflow SET cursor=?,slot=?,error='' WHERE id=? AND cursor=? AND slot=? AND live=? AND enabled=1`)
    .bind(done?0:page.at(-1).pos,slot,w.id,w.cursor,w.slot,w.live));
  await db.batch(writes);
  return writes.length-1;
}

async function advance(env:any,run:Data,now:Date) {
  const db=env.DB,g:Graph=JSON.parse(run.graph),t=trigger(g);
  const stamp=new Date().toISOString();
  const claim=await db.prepare(`UPDATE hlp_workflow_run SET state='running',stamp=? WHERE id=? AND state='waiting' AND stamp=?
    AND EXISTS(SELECT 1 FROM hlp_workflow WHERE id=? AND enabled=1)`).bind(stamp,run.id,run.stamp,run.workflow).run();
  if(!claim.meta.changes) return;
  const trace:Trace[]=JSON.parse(run.trace);
  let sent=false;
  const finish=async(state:string,reason='',node=run.node,due=now.toISOString(),extra:any[]=[])=>{
    const write=db.prepare(`UPDATE hlp_workflow_run SET state=?,reason=?,trace=?,node=?,due=?,stamp=? WHERE id=? AND stamp=? AND state='running'`)
      .bind(state,reason,JSON.stringify(trace),node,due,new Date().toISOString(),run.id,stamp);
    await record(db,'',run.id,'workflow '+state,[write,...extra],{node,workflow:run.workflow});
  };
  try {
    const data=await current(db,t,run.ref,run.started,now);
    if(!data||!eligible(t,data,now)) return await finish('stopped','Record no longer eligible');
    let n=g.nodes.find(s=>s.id===run.node);
    while(n) {
      const {next,due,step}=decide(g,n,data,now);
      if(actions.includes(n.kind)) {
        const action=await prepareAction(env,g,n,data,run);
        const latest=await current(db,t,run.ref,run.started,now);
        if(JSON.stringify(latest)!==JSON.stringify(data)) return await finish('held','Record changed during preparation',n.id);
        const day=kolkataDayString(now);
        const reserved=await db.prepare(`INSERT OR IGNORE INTO hlp_workflow_action(id,runId,recipient,day)
          SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM hlp_workflow WHERE id=? AND enabled=1)
          AND EXISTS(SELECT 1 FROM hlp_workflow_run WHERE id=? AND state='running' AND stamp=?)
          AND (?='' OR (SELECT COUNT(*) FROM hlp_workflow_action WHERE recipient=? AND day=?)<?)`)
          .bind(action.key,run.id,action.recipient,day,run.workflow,run.id,stamp,action.recipient,action.recipient,day,t.cap||2).run();
        if(!reserved.meta.changes) return await finish('held','Paused, duplicate or daily limit',n.id);
        sent=true;
        step.result=await action.submit();
        trace.push(step);
        return await finish('waiting','',next,now.toISOString(),[db.prepare('UPDATE hlp_workflow_action SET receipt=? WHERE id=?').bind(step.result,action.key)]);
      }
      trace.push(step);
      if(!next) return await finish('complete');
      if(n.kind==='approval') return await finish('approval','Awaiting owner',next);
      if(due>now) return await finish('waiting','',next,due.toISOString());
      run.node=next;
      n=g.nodes.find(s=>s.id===next);
    }
  } catch(error:any) {
    await finish(sent?'uncertain':'held',sent?'Check action receipt before any further send':String(error.message||'Preparation failed').slice(0,180));
  }
}

export async function processWorkflows(env:any,now:Date) {
  if(isolated(env)) return 0;
  const db=env.DB;
  bindGatewayContext({db,env});
  const flows=await db.prepare(`SELECT w.id,w.cursor,w.slot,w.live,v.graph FROM hlp_workflow w
    JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=w.live WHERE w.enabled=1`).all();
  if(!flows.results.length) return 0;
  let count=0;
  for(const w of flows.results) {
    try { count+=await enrollPage(db,w,now); }
    catch(e:any) { await db.prepare('UPDATE hlp_workflow SET error=? WHERE id=?').bind(String(e.message).slice(0,180),w.id).run(); }
  }
  await db.prepare(`UPDATE hlp_workflow_run SET state='uncertain',reason='Interrupted execution; review before resending'
    WHERE state='running' AND stamp<?`).bind(new Date(now.getTime()-900000).toISOString()).run();
  const jobs=await db.prepare(`SELECT r.*,v.graph FROM hlp_workflow_run r JOIN hlp_workflow w ON w.id=r.workflow
    JOIN hlp_workflow_version v ON v.workflow=r.workflow AND v.revision=r.revision
    WHERE w.enabled=1 AND r.state='waiting' AND r.due<=? ORDER BY r.due,r.rowid LIMIT 5`).bind(now.toISOString()).all();
  for(const run of jobs.results) await advance(env,run,now);
  return count+jobs.results.length;
}
