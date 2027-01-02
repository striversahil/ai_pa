import { isolated } from '../integrations/gateway/adapters/ap-flow';
import { kolkataDayString } from '../../shared/ist-time';
import { record } from '../ap-flow/messaging/audit';
import { actions,closePaths,PATH_END,context,decide,eligible,flattenAi,getPath,interpolate,loopItems,matches,nextSlot,outputs,trigger,type Data,type Graph,type Step,type Trace } from './engine';
import { aggregate,describeMerge,mergeOutput } from './steps';
import { advanceSla } from './delivery';
import { candidates,changedField,current,search } from './records';
import { prepareAction } from './actions';
import { applyUpdate,moveTask } from './mutations';
import { AI_DAILY_LIMIT,AI_RUN_LIMIT,runAi } from './ai';
import { namedOutputs,outputVars,snapshot,enterLoop,finishItem,type Loop } from './expressions';
import { route } from './engine';
import { traceJson } from './operations';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { resolveTypedNode,resolveTypedValue } from './typed-values';
import { recordFree,startedText,startInput,STARTED_ELSEWHERE } from './inputs';
import { planEvent,sentText } from './custom-events';
import { moved,stageMove } from './stage-moves';
import { sandboxStep } from './sandbox';

type Pending = {index:number;node:string;kind:string;enteredAt:string;iteration:string;outcome:string;error:string};
const parse = <T,>(raw:unknown,fallback:T):T => { try { const v=JSON.parse(String(raw??'')); return (v??fallback) as T; } catch { return fallback; } };
const target = (g:Graph,n:Step,port:string) => outputs(g,n).find(e=>e.port===port)?.to;
const dataVars = (vars:Data) => Object.fromEntries(Object.entries(vars).filter(([k])=>!k.startsWith('__')));
function canonical(v:any):string { return Array.isArray(v) ? '['+v.map(canonical).join(',')+']' : v&&typeof v==='object' ? '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}' : JSON.stringify(v); }

/** `parent` is the run whose event started this one: carried on with it, never waited for. */
export function enrollment(db:any,w:Data,ref:string,occurrence:string,started:string,vars:Data={},id:string=crypto.randomUUID(),parent='') {
  const t=trigger(JSON.parse(w.graph));
  return db.prepare(`INSERT OR IGNORE INTO hlp_workflow_run(id,workflow,revision,ref,occurrence,node,state,due,stamp,started,vars,parentRunId)
    SELECT ?,?,?,?,?,?,'waiting',?,?,?,?,? WHERE EXISTS (SELECT 1 FROM hlp_workflow WHERE id=? AND enabled=1 AND live=?)`)
    .bind(id,w.id,w.live,ref,t.once&&!recordFree(t)?'once':occurrence,t.id,started,started,started,JSON.stringify(vars),parent,w.id,w.live);
}

/** `asIfDue` treats a schedule as due now and leaves its next time alone (sandbox check). */
export async function enrollPage(db:any,w:Data,now:Date,asIfDue=false) {
  const t=trigger(JSON.parse(w.graph));
  const scheduled=t.mode==='schedule',moves=stageMove(t),slotNow=asIfDue?now.toISOString():w.slot;
  if(['manual','handover',...STARTED_ELSEWHERE].includes(t.mode)||scheduled&&slotNow>now.toISOString()) return 0;
  // Without a CRM record there is one run per set time; its ref never changes, so a repeated slot is ignored.
  const page=scheduled&&recordFree(t)?[{pos:0,ref:`input:${w.id}`}]:await candidates(db,t,w.cursor,40);
  if(!scheduled&&!page.length) return 0;
  const writes:any[]=[];
  for(const item of page) {
    if(!item.ref) continue;
    if(moves&&!moved(t,item)) continue;
    if(t.mode==='changed'&&!moves&&!(t.includeCreated&&item.action==='created')&&!JSON.parse(item.changesJson||'{}')[changedField(t.source,t.field)]) continue;
    const started=scheduled?slotNow:item.createdAt;
    if(scheduled||t.once) {
      const row=await current(db,t,item.ref,started,now);
      if(!row||!eligible(t,row,now)) continue;
    }
    writes.push(enrollment(db,w,item.ref,scheduled?slotNow:item.eventId,started,t.mode==='business'?{event:item}:{}));
  }
  const done=scheduled&&page.length<40;
  const slot=done&&!asIfDue?nextSlot(t,now):w.slot;
  writes.push(db.prepare(`UPDATE hlp_workflow SET cursor=?,slot=?,error='' WHERE id=? AND cursor=? AND slot=? AND live=? AND enabled=1`)
    .bind(done?0:page.at(-1).pos,slot,w.id,w.cursor,w.slot,w.live));
  await db.batch(writes);
  return writes.length-1;
}

export async function advance(env:any,run:Data,now:Date) {
  const db=env.DB,g=closePaths(JSON.parse(run.graph)),t=trigger(g);
  const stamp=new Date().toISOString();
  const claim=await db.prepare(`UPDATE hlp_workflow_run SET state='running',stamp=? WHERE id=? AND state='waiting' AND stamp=?
    AND EXISTS(SELECT 1 FROM hlp_workflow WHERE id=? AND enabled=1)`).bind(stamp,run.id,run.stamp,run.workflow).run();
  if(!claim.meta.changes) return;
  const trace:Trace[]=parse(run.trace,[]);
  const vars:Data=parse(run.vars,{});
  const loops:Loop[]=parse(run.loops,[]);
  const pending:Pending[]=[];
  let sent=false;
  const iteration=()=>loops.map(l=>l.index).join('.');
  const referenced=new Set(Array.from(String(run.graph).matchAll(/\bnodes\.([\w-]+)/g),m=>m[1]));
  let data:Data={},active=g.nodes.find(s=>s.id===run.node);
  let input='',enteredAt=stamp;
  const push=(n:Step,result:string,port:string,outcome:string,error='',output:Data={port}) => {
    if(referenced.has(n.id)) {
      vars.nodes=snapshot(vars.nodes,n,output);
      data={...data,nodes:vars.nodes};
      for(const loop of loops) (loop.visited??=[]).push(n.id);
    }
    const at=new Date().toISOString();
    trace.push({id:n.id,kind:n.kind,at,result:result.slice(0,1200),port,outcome,iteration:iteration(),input,output:traceJson(output),
      duration:Math.max(0,Date.parse(at)-Date.parse(enteredAt))});
    pending.push({index:trace.length-1,node:n.id,kind:n.kind,enteredAt,iteration:iteration(),outcome,error});
  };
  const finish=async(state:string,reason='',node=active?.id||run.node,due=now.toISOString(),extra:any[]=[])=>{
    if(active&&['held','uncertain'].includes(state)) push(active,reason,'error',state,reason);
    const writes:any[]=[db.prepare(`UPDATE hlp_workflow_run SET state=?,reason=?,trace=?,node=?,due=?,stamp=?,vars=?,loops=? WHERE id=? AND stamp=? AND state='running'`)
      .bind(state,reason,JSON.stringify(trace),node,due,new Date().toISOString(),JSON.stringify(vars),JSON.stringify(loops),run.id,stamp)];
    for(const s of pending) {
      writes.push(db.prepare(`INSERT OR IGNORE INTO hlp_workflow_step(id,runId,workflow,revision,node,iteration,kind,enteredAt,exitedAt,outcome,error)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(`${run.id}:${s.index}`,run.id,run.workflow,run.revision,s.node,s.iteration,s.kind,
        s.enteredAt,new Date().toISOString(),s.outcome,s.error.slice(0,300)));
    }
    const doneChild=['complete','stopped'].includes(state) && run.parentRunId;
    if(doneChild) writes.push(db.prepare(`UPDATE hlp_workflow_run SET due=?,stamp=? WHERE id=? AND state='waiting' AND node=?`)
      .bind(new Date().toISOString(),`wake:${run.id}:${crypto.randomUUID()}`,run.parentRunId,run.parentNode));
    await record(db,'',run.id,'workflow '+state,[...writes,...extra],{node,workflow:run.workflow});
  };
  try {
    const dv=dataVars(vars);
    const row=await current(db,t,run.ref,run.started,now,dv);
    if(!row) return await finish('stopped','Record no longer exists');
    data=row;
    const sync=()=>{ data=context(t.source,{...data,...dataVars(vars)},run.started); };
    let n:Step|undefined=g.nodes.find(s=>s.id===run.node);
    while(n) {
      active=n;enteredAt=new Date().toISOString();
      const {nodes:prior,...fields}=data;
      input=traceJson({...fields,upstream:Object.keys(prior||{})});
      if(pending.length>=50) return await finish('waiting','Continuing batch',n.id);
      if(n.id!==PATH_END&&!eligible(t,data,now)) { push(n,'Exit condition met','','stopped'); return await finish('stopped','Record no longer eligible'); }
      const kind=n.kind;
      if(n.disabled&&kind!=='trigger') {
        push(n,'Disabled · skipped','next','skipped');
        const next=target(g,n,'next')||outputs(g,n)[0]?.to;
        n=g.nodes.find(s=>s.id===next);continue;
      }
      if(kind==='trigger') {
        push(n,startedText(t,data),'next','ok','',data);
        n=g.nodes.find(s=>s.id===target(g,n!, 'next')); continue;
      }
      n=resolveTypedNode(n,data);
      const recorded=isolated(env)?await sandboxStep(env,g,n,data,now):null;
      if(recorded) {
        Object.assign(vars,recorded.vars);sync();
        push(n,recorded.result,recorded.port,'ok','',recorded.output);
        n=g.nodes.find(s=>s.id===target(g,n!,recorded.port));continue;
      }
      if(kind==='condition') {
        const yes=matches(n,data,now), port=yes?'yes':'no';
        push(n,port,port,port); const id=target(g,n,port); n=g.nodes.find(s=>s.id===id); continue;
      }
      if(kind==='filter') {
        const node=n;
        let list=getPath(data,node.items);
        if(typeof list==='string'){try{list=JSON.parse(list);}catch{list=[];}}
        check(Array.isArray(list)&&list.length<=1000,'Choose an array of up to 1,000 records');
        const records=list.filter((row:Data)=>matches({rules:node.rules,join:node.join},row,now,data));
        const out={records,count:records.length,skipped:list.length-records.length};
        vars.records=records;sync();
        push(node,`Kept ${out.count}/${list.length} record(s)`,'next','ok','',out);
        n=g.nodes.find(s=>s.id===target(g,node,'next'));continue;
      }
      if(kind==='router'||kind==='switch') {
        const {id,ports}=route(g,n,data,now,loops);
        push(n,ports.join(', '),ports[0],'ok','',{ports});
        n=g.nodes.find(s=>s.id===id);continue;
      }
      if(kind==='wait') {
        const {due}=decide(g,n,data,now);
        push(n,`Resume ${due.toISOString()}`,'next','waiting','',{due:due.toISOString()});
        return await finish('waiting','',target(g,n,'next'),due.toISOString());
      }
      if(kind==='merge'||kind==='aggregate') {
        const out=kind==='merge'?mergeOutput(n,data):aggregate(n,data);
        if(out.records) {vars.records=out.records;sync();}
        push(n,kind==='merge'?describeMerge(out):`${out.count} groups`,'next','ok','',out);
        n=g.nodes.find(s=>s.id===target(g,n!,'next'));continue;
      }
      if(kind==='sla') {
        const result=await advanceSla(env,n,data,now,vars,run);
        if(result.wake) vars.__watch={dueAt:data.dueAt??'',relative:!!n.minutes,status:data.status,owner:data.assigneeId||'',
          ...(n.reopen&&result.output?.status==='closed'?{reopen:true}:{})};
        else delete vars.__watch;
        push(n,result.message,result.wake?'':'next',result.wake?'waiting':'ok','',result.output);
        if(result.wake) return await finish('waiting',result.message,n.id,result.wake);
        n=g.nodes.find(s=>s.id===target(g,n!,'next'));continue;
      }
      if(kind==='wait_event') {
        const markerKey=`__wait.${n.id}.${iteration()}`;
        if(matches(n,data,now)) {
          delete vars[markerKey]; push(n,'Condition matched','received','received');
          n=g.nodes.find(s=>s.id===target(g,n!, 'received')); continue;
        }
        const marker=vars[markerKey];
        if(!marker) {
          const until=new Date(now.getTime()+n.timeout*(n.timeoutUnit==='minutes'?60000:n.timeoutUnit==='hours'?3600000:86400000));
          vars[markerKey]={at:now.toISOString(),until:until.toISOString()};
          push(n,`Waiting for condition until ${until.toISOString()}`,'','waiting');
          return await finish('waiting','Waiting for condition',n.id,new Date(Math.min(now.getTime()+60000,until.getTime())).toISOString());
        }
        if(now.getTime()>=Date.parse(marker.until)) {
          delete vars[markerKey]; push(n,'Wait timed out','timeout','timeout');
          n=g.nodes.find(s=>s.id===target(g,n!, 'timeout')); continue;
        }
        return await finish('waiting','Waiting for condition',n.id,new Date(Math.min(now.getTime()+60000,Date.parse(marker.until))).toISOString());
      }
      if(kind==='approval') {
        push(n,`Approval requested: ${interpolate(n.body,data).slice(0,180)}`,'next','waiting');
        vars.__approval={node:n.id,expires:n.expires?new Date(+now+n.expires*60000).toISOString():null};
        return await finish('approval','Awaiting owner',target(g,n,'next'));
      }
      if(kind==='foreach') {
        let list=getPath(data,n.items);
        if(typeof list==='string'){try{list=JSON.parse(list);}catch{list=[];}}
        const prep=loopItems(n,list,data,now);
        const items:Data[]=prep.items;
        if(!items.length) {
          push(n,prep.total?'No eligible items':'No items','done','done','',
            {records:[],count:0,succeeded:0,failed:0,skipped:prep.skipped,truncated:prep.truncated,total:prep.total});
          n=g.nodes.find(s=>s.id===target(g,n!, 'done')); continue;
        }
        loops.push(enterLoop(n,items,data,target(g,n,'next')!,target(g,n,'done')!,prep.skipped));
        vars.item=items[0]; vars.index=0; sync();
        push(n,`Item 1/${items.length}${prep.skipped?` · ${prep.skipped} skipped`:''}${prep.truncated?` · ${prep.truncated} over limit`:''}`,
          'next','next','',{item:items[0],index:0,total:items.length,skipped:prep.skipped,truncated:prep.truncated});
        n=g.nodes.find(s=>s.id===target(g,n!, 'next')); continue;
      }
      if(kind==='search') {
        const out=await search(db,n,now,data); vars.records=out.records; sync();
        push(n,`Found ${out.count} record(s)${out.truncated?' · more matches available':''}`,'next','ok','',out);
        n=g.nodes.find(s=>s.id===target(g,n!, 'next')); continue;
      }
      if(kind==='transition') {
        const out=await moveTask(env,n,data,run);
        push(n,`${out.previous} → ${out.status}`,'next','ok','',out);
        return await finish('waiting','',target(g,n,'next'));
      }
      if(kind==='update') {
        const result=await applyUpdate(env,g,n,data,run);
        push(n,result,'next','ok');
        const updated=await current(db,t,run.ref,run.started,now,dataVars(vars)); if(updated) data=updated;
        n=g.nodes.find(s=>s.id===target(g,n!, 'next')); continue;
      }
      if(kind==='set_output') {
        const values=namedOutputs(n,data);
        Object.assign(vars,outputVars(values));
        sync();
        push(n,'Output values saved','next','ok','',values);
        n=g.nodes.find(s=>s.id===target(g,n!, 'next')); continue;
      }
      if(kind==='ai') {
        const dayStart=`${kolkataDayString(now)}T00:00:00+05:30`;
        const [daily,perRun]=await Promise.all([
          db.prepare(`SELECT COUNT(*) n FROM hlp_workflow_step WHERE workflow=? AND kind='ai' AND enteredAt>=?`).bind(run.workflow,dayStart).first(),
          db.prepare(`SELECT COUNT(*) n FROM hlp_workflow_step WHERE runId=? AND kind='ai'`).bind(run.id).first(),
        ]);
        if(Number(daily?.n||0)>=AI_DAILY_LIMIT) return await finish('held','AI daily budget reached',n!.id);
        if(Number(perRun?.n||0)>=AI_RUN_LIMIT) return await finish('held','AI per-run budget reached',n!.id);
        try {
          const node=n!;
          const out=await runAi(env,node,data,run);
          Object.assign(vars,flattenAi(node.id,out.result)); sync();
          push(node,`AI ${node.operation}: ${out.model}`,'next','ok','',out.result);
          n=g.nodes.find(s=>s.id===target(g,node,'next'));
        } catch(e:any) {
          if(e?.code==='no-provider') return await finish('held','No AI provider configured',n!.id);
          if(!target(g,n!,'error')) throw e;
          push(n!,String(e?.message||'AI failed'),'error','error',String(e?.message||'AI failed'));
          n=g.nodes.find(s=>s.id===target(g,n!, 'error'));
        }
        continue;
      }
      if(kind==='run_workflow') {
        const markerKey=loops.length?`__child.${n.id}.${iteration()}`:`__child.${n.id}`;
        const lookupId=vars[markerKey];
        if(lookupId) {
          const child=await db.prepare('SELECT * FROM hlp_workflow_run WHERE id=?').bind(lookupId).first();
          if(!child) return await finish('held','Child execution missing',n.id);
          if(child.state==='complete') {
            const childVars=parse(child.vars,{}) as Data;
            const result:Data={};
            for(const [k,v] of Object.entries(childVars)) if(k.startsWith('output.')) {vars[k]=v;result[k.slice(7)]=v;}
            delete vars[markerKey]; sync();
            push(n,`Child workflow complete (${child.id})`,'next','ok','',result);
            n=g.nodes.find(s=>s.id===target(g,n!, 'next')); continue;
          }
          if(['stopped','failed','held','uncertain'].includes(child.state)) {
            delete vars[markerKey];
            if(!target(g,n,'error')) throw new Error(`Child workflow ${child.state}: ${child.reason||''}`.trim());
            push(n,`Child workflow ${child.state}: ${child.reason||''}`.trim(),'error','error',child.reason||child.state);
            n=g.nodes.find(s=>s.id===target(g,n!, 'error')); continue;
          }
          return await finish('waiting','Awaiting child workflow',n.id,new Date(now.getTime()+60000).toISOString());
        }
        const childGraphRow=await db.prepare(`SELECT v.graph,w.enabled FROM hlp_workflow_version v JOIN hlp_workflow w ON w.id=v.workflow
          WHERE v.workflow=? AND v.revision=? AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)`)
          .bind(n.workflowId,n.revision).first();
        if(!childGraphRow || !childGraphRow.enabled) return await finish('held','Child workflow is not published and active',n.id);
        const childGraph:Graph=JSON.parse(childGraphRow.graph), ct=trigger(childGraph);
        const childId=crypto.randomUUID();
        let childVars:Data={};
        for(const input of n.inputs||[]) {
          if(input && /^[a-zA-Z][\w]{0,40}$/.test(String(input.name||''))) childVars[`input.${input.name}`]=interpolate(String(input.value||''),data);
        }
        // A "called" trigger declares its values; older children keep taking loose text.
        if(ct.mode==='called') {
          try { childVars=startInput(ct,Object.fromEntries(Object.entries(childVars).map(([k,v])=>[k.slice(6),v]))); }
          catch(e:any) {
            if(!target(g,n,'error')) throw e;
            push(n,e.message,'error','error',e.message);
            n=g.nodes.find(s=>s.id===target(g,n!,'error')); continue;
          }
        }
        vars[markerKey]=childId;
        push(n,`Started child workflow ${childId}`,'next','waiting');
        const insert=db.prepare(`INSERT OR IGNORE INTO hlp_workflow_run(id,workflow,revision,ref,occurrence,node,state,due,stamp,started,vars,parentRunId,parentNode)
          VALUES (?,?,?,?,?,?, 'waiting',?,?,?,?,?,?)`)
          .bind(childId,n.workflowId,n.revision,run.ref,`sub:${run.id}:${n.id}:${iteration()}`,ct.id,now.toISOString(),now.toISOString(),
            now.toISOString(),JSON.stringify(childVars),run.id,n.id);
        return await finish('waiting','Awaiting child workflow',n.id,new Date(now.getTime()+60000).toISOString(),[insert]);
      }
      if(kind==='send_event') {
        const values=Object.fromEntries((n.inputs||[]).map((i:Data)=>[i.name,interpolate(String(i.value||''),data)]));
        const plan=await planEvent(db,n.eventName,values,`${run.id}:${n.id}:${iteration()}`,now,run.id);
        push(n,sentText(n.eventName,plan),'next','ok','',{event:n.eventName,started:plan.ids.length});
        return await finish('waiting','',target(g,n,'next'),now.toISOString(),plan.writes);
      }
      if(kind==='stop' || kind==='note') {
        if(kind==='stop'&&n.id!==PATH_END) push(n,'End','','ok');
        n=undefined;
      } else if(actions.includes(kind)) {
        const loopKey=iteration();
        const action=await prepareAction(env,g,n,data,run,loopKey);
        const latest=await current(db,t,run.ref,run.started,now,dataVars(vars));
        if(canonical(latest)!==canonical(data)) return await finish('held','Record changed during preparation',n.id);
        const day=kolkataDayString(now);
        const cap=resolveTypedValue(t.cap??2,data,'integer','Recipient daily limit');
        check(cap>=1&&cap<=10,'Daily cap must be 1–10');
        const reserved=await db.prepare(`INSERT OR IGNORE INTO hlp_workflow_action(id,runId,recipient,day,channel,template)
          SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM hlp_workflow WHERE id=? AND enabled=1)
          AND EXISTS(SELECT 1 FROM hlp_workflow_run WHERE id=? AND state='running' AND stamp=?)
          AND (?='' OR (SELECT COUNT(*) FROM hlp_workflow_action WHERE recipient=? AND day=?)<?)`)
          .bind(action.key,run.id,action.recipient,day,action.channel,action.template,run.workflow,run.id,stamp,action.recipient,action.recipient,day,cap).run();
        if(!reserved.meta.changes) return await finish('held','Paused, duplicate or daily limit',n.id);
        sent=true;
        const receipt=await action.submit();
        const actionOutput:Data=action.output||{port:'next'};
        const meta={runId:run.id,workflow:run.workflow,revision:run.revision,node:n.id,iteration:loopKey,ref:run.ref,receipt};
        const output={...actionOutput,receipt,meta};
        const body=actionOutput.body?String(actionOutput.body):'';
        const result=body?`${receipt} · ${body.slice(0,kind==='task'?200:1000)}`:receipt;
        push(n,result,'next','ok','',output);
        const next=target(g,n,'next');
        return await finish('waiting','',next,now.toISOString(),[db.prepare('UPDATE hlp_workflow_action SET receipt=? WHERE id=?').bind(receipt,action.key)]);
      } else {
        push(n,`Unhandled node ${kind}`,'','error',`Unhandled ${kind}`);
        return await finish('held',`Unhandled node ${kind}`,n.id);
      }
      if(n) continue;
      // Terminal node: advance an enclosing foreach, else complete.
      if(loops.length) {
        const current=loops.at(-1)!;
        if(current.routes) current.outcome='complete';
        const next=finishItem(current,data);
        if(next.done) loops.pop();
        Object.assign(vars,next.patch);sync();
        n=g.nodes.find(s=>s.id===next.id);continue;
      }
      return await finish('complete');
    }
    return await finish('complete');
  } catch(error:any) {
    if(!sent&&active?.retries&&/temporar|overloaded|timeout|D1_ERROR.*busy/i.test(error.message||'')) {
      const key=`__retry.${active.id}.${iteration()}`;
      const attempt=vars[key]=(vars[key]||0)+1;
      if(attempt<=active.retries) {
        const due=new Date(+now+(active.retryMinutes||1)*60000*2**(attempt-1));
        push(active,error.message,'error','retrying',error.message);
        return finish('waiting',`Retry ${attempt}/${active.retries}`,active.id,due.toISOString());
      }
    }
    if(!sent&&loops.length) {
      let at=-1;
      for(let i=loops.length-1;i>=0;i--) if(!loops[i].routes&&loops[i].errors==='continue'){at=i;break;}
      if(at>=0) {
        const message=String(error?.message||'Step failed').slice(0,300);
        const loop=loops[at];
        loops.splice(at+1);
        const state={...data,...dataVars(vars),nodes:vars.nodes};
        const next=finishItem(loop,state,message);
        if(next.done) loops.splice(at,1);
        Object.assign(vars,next.patch);
        if(active) push(active,message,'error','error',message);
        return await finish('waiting','Item failed · continuing',next.id,now.toISOString());
      }
    }
    await finish(sent?'uncertain':'held',sent?'Check action receipt before any further send':String(error.message||'Preparation failed').slice(0,180));
  }
}

export { processWorkflows } from './scheduler';
