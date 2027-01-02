// Custom events: a name the owner makes up. Sending it starts every live workflow
// whose trigger listens for that name. Sent by a step, by hand, or to one secret address.
import { record } from '../ap-flow/messaging/audit';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { countCall,EVENTS_HOOK,hookByToken,pickValues,readBody,refuse } from './hooks';
import { EVENT_NAME,startInput } from './inputs';
import { trigger,type Data } from './registry';
import { enrollment } from './runner';
import { sha256Hex } from '../integrations/service';

const MAX_LISTENERS=20,MAX_CHAIN=5;
type Plan={writes:any[];ids:string[];skipped:{name:string;reason:string}[]};

/** How many events in a row led to this run, through sub-workflows too. */
async function chain(db:any,runId:string):Promise<number> {
  const row=await db.prepare(`WITH RECURSIVE up(id,node,step) AS (
      SELECT parentRunId,parentNode,1 FROM hlp_workflow_run WHERE id=? AND parentRunId<>''
      UNION ALL SELECT r.parentRunId,r.parentNode,up.step+1 FROM hlp_workflow_run r JOIN up ON r.id=up.id WHERE r.parentRunId<>'' AND up.step<50)
    SELECT COUNT(*) n FROM up WHERE node=''`).bind(runId).first();
  return Number(row?.n||0);
}
/** The runs an event would start. `key` makes a repeat of the same event start nothing. */
export async function planEvent(db:any,name:string,values:Data,key:string,now:Date,parent=''):Promise<Plan> {
  check(EVENT_NAME.test(name),'Name the event, such as order.paid');
  check(!parent||await chain(db,parent)<MAX_CHAIN,`Stopped a possible loop: events started each other ${MAX_CHAIN} times in a row`);
  const {results}=await db.prepare(`SELECT w.id,w.name,w.live,v.graph FROM hlp_workflow w
    JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=w.live
    WHERE w.enabled=1 AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)
    AND EXISTS(SELECT 1 FROM json_each(v.graph,'$.nodes') j WHERE json_extract(j.value,'$.kind')='trigger'
      AND json_extract(j.value,'$.mode')='custom' AND json_extract(j.value,'$.eventName')=?)
    ORDER BY w.name,w.id LIMIT ?`).bind(name,MAX_LISTENERS+1).all();
  check(results.length<=MAX_LISTENERS,`More than ${MAX_LISTENERS} live workflows listen for ${name}`);
  const plan:Plan={writes:[],ids:[],skipped:[]},at=now.toISOString();
  for(const w of results) {
    const t=trigger(JSON.parse(w.graph)),id=crypto.randomUUID();
    try { plan.writes.push(enrollment(db,w,`input:${w.id}`,`event:${key}`,at,startInput(t,pickValues(t,values)),id,parent));plan.ids.push(id); }
    catch(e:any) { plan.skipped.push({name:w.name,reason:String(e?.message||'Invalid values')}); }
  }
  return plan;
}
/** The sending step's line in a run. */
export function sentText(name:string,{ids,skipped}:Plan):string {
  const missed=skipped.map(s=>` · skipped ${s.name}: ${s.reason}`).join('');
  return `Sent ${name} · ${ids.length?`started ${ids.length} workflow${ids.length>1?'s':''}`:skipped.length?'started none':'no live workflow listens for it'}${missed}`;
}
/** Send now and report which runs really started; a repeat starts none. */
async function emit(db:any,actor:string,name:string,values:Data,key:string,now:Date) {
  const plan=await planEvent(db,name,values,key,now);
  if(!plan.ids.length) return {runIds:[] as string[],skipped:plan.skipped};
  await record(db,actor,name,'custom event',plan.writes);
  const found=await db.prepare('SELECT id FROM hlp_workflow_run WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(plan.ids)).all();
  return {runIds:found.results.map((r:Data)=>String(r.id)),skipped:plan.skipped};
}
/** The owner's "Send event" button. */
export async function sendByHand(env:any,actor:string,input:Data,now:Date) {
  const data=input.data||{};
  check(typeof data==='object'&&!Array.isArray(data),'Invalid event values');
  const {runIds,skipped}=await emit(env.DB,actor,String(input.event||''),data,crypto.randomUUID(),now);
  check(runIds.length||!skipped.length,skipped.map(s=>`${s.name}: ${s.reason}`).join(' · '));
  return {started:runIds.length,runIds,runId:runIds[0]};
}
/** One call from another system: {"event":"order.paid","id":"optional","data":{…}}. */
export async function receiveEvent(env:any,call:{token:string;raw:string;type:string;eventId:string},now:Date) {
  const db=env.DB,hook=await hookByToken(db,call.token);
  if(hook?.workflow!==EVENTS_HOOK) return refuse(404,'Unknown event address');
  await countCall(db,EVENTS_HOOK,now);
  const body=readBody(call.raw,call.type),name=String(body.event||''),data=body.data??{};
  check(EVENT_NAME.test(name),'Name the event in "event", such as order.paid');
  check(typeof data==='object'&&!Array.isArray(data),'Put the values in "data" as an object');
  const id=call.eventId.trim()||(['string','number'].includes(typeof body.id)?String(body.id):'');
  const {runIds,skipped}=await emit(db,'',name,data,id?await sha256Hex(`${name}:${id}`):crypto.randomUUID(),now);
  return {runIds,...(skipped.length?{problems:[...new Set(skipped.map(s=>s.reason))]}:{})};
}
