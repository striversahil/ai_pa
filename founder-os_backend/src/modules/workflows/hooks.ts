// Webhook triggers: a private address that starts a workflow from outside the CRM.
// The address and the signing secret are sealed; only the token's hash is looked up.
import { record } from '../ap-flow/messaging/audit';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { sha256Hex,verifyHmac } from '../integrations/service';
import { decryptSecrets,encryptSecrets,vaultKey } from '../integrations/gateway/vault';
import { getPath } from './expressions';
import { inputNames,startInput } from './inputs';
import { trigger,type Data,type Step } from './registry';
import { enrollment } from './runner';

export const CALLS_PER_MINUTE=60,BODY_LIMIT=64*1024;
/** The one address for custom events shares the webhook table under this reserved key (workflow ids are UUIDs).
 * mirror: founder-os_frontend/src/integrations/workflow-starts.ts EVENTS_HOOK */
export const EVENTS_HOOK='custom-events';
const LISTEN_MS=2*60000,SAMPLE_MS=60*60000;
export type Call={token:string;raw:string;type:string;signature:string;eventId:string;test:boolean};
export const refuse=(status:number,message:string):never=>{ throw Object.assign(new Error(message),{status}); };
const secretText=(bytes:number)=>Array.from(crypto.getRandomValues(new Uint8Array(bytes)),b=>b.toString(16).padStart(2,'0')).join('');
export const hookByToken=async(db:any,token:string)=>db.prepare('SELECT * FROM hlp_workflow_hook WHERE tokenHash=?').bind(await sha256Hex(token)).first();
const row=(db:any,id:string)=>db.prepare('SELECT * FROM hlp_workflow_hook WHERE workflow=?').bind(id).first();

/** What the owner sees in the trigger settings; null until an address exists. */
export async function hookView(env:any,id:string,now:Date) {
  const h=await row(env.DB,id);
  if(!h) return null;
  const {token='',secret=''}=await decryptSecrets(h.sealed,vaultKey(env));
  const fresh=h.sample&&h.sampleAt>new Date(+now-SAMPLE_MS).toISOString();
  const events=id===EVENTS_HOOK;
  return {path:token?`/api/webhooks/${events?'workflow-event':'workflow'}/${token}`:'',testPath:token&&!events?`/api/webhooks/workflow-test/${token}`:'',secret,
    listening:h.listenUntil>now.toISOString(),sample:fresh?JSON.parse(h.sample):null,lastCall:h.lastCall};
}
async function seal(env:any,actor:string,id:string,now:Date,operation:string) {
  const token=secretText(24),secret=secretText(24),at=now.toISOString();
  const sealed=await encryptSecrets({token,secret},vaultKey(env));
  await record(env.DB,actor,id,operation,[env.DB.prepare(`INSERT INTO hlp_workflow_hook(workflow,tokenHash,sealed,createdAt,updatedAt) VALUES(?,?,?,?,?)
    ON CONFLICT(workflow) DO UPDATE SET tokenHash=excluded.tokenHash,sealed=excluded.sealed,listenUntil='',sample='',updatedAt=excluded.updatedAt`)
    .bind(id,await sha256Hex(token),sealed,at,at)]);
}
export async function ensureHook(env:any,actor:string,id:string,now:Date) {
  if(!await row(env.DB,id)) await seal(env,actor,id,now,'create webhook address');
}
export async function changeHook(env:any,actor:string,input:Data,now:Date) {
  const {id,op}=input,db=env.DB;
  check(id===EVENTS_HOOK?['create','rotate'].includes(op):await db.prepare('SELECT 1 FROM hlp_workflow WHERE id=?').bind(id).first(),'Save the workflow first');
  if(op==='create') await ensureHook(env,actor,id,now);
  else if(op==='rotate') await seal(env,actor,id,now,'replace webhook address');
  else {
    check(['listen','stop'].includes(op),'Unknown webhook action');
    await ensureHook(env,actor,id,now);
    await db.prepare(op==='listen'?"UPDATE hlp_workflow_hook SET listenUntil=?,sample='' WHERE workflow=?":'UPDATE hlp_workflow_hook SET listenUntil=? WHERE workflow=?')
      .bind(op==='listen'?new Date(+now+LISTEN_MS).toISOString():'',id).run();
  }
  return hookView(env,id,now);
}

/** Services send the HMAC-SHA256 of the raw body as hex or base64, often after "sha256=". */
async function signatureState(raw:string,header:string,secret:string) {
  const given=header.trim().replace(/^sha256=/i,'');
  if(!given) return 'missing';
  const text=/^[0-9a-f]{64}$/i.test(given)?btoa(String.fromCharCode(...given.match(/../g)!.map(h=>parseInt(h,16)))):given;
  return secret&&await verifyHmac(raw,text,secret).catch(()=>false)?'valid':'invalid';
}
export function readBody(raw:string,type:string):Data {
  if(!raw.trim()) return {};
  if(/x-www-form-urlencoded/i.test(type)) return Object.fromEntries(new URLSearchParams(raw));
  let body:unknown;
  try { body=JSON.parse(raw); } catch { check(false,'Send the body as JSON'); }
  check(body&&typeof body==='object','Send a JSON object');
  return body as Data;
}
const plain=(value:unknown)=>value&&typeof value==='object'?JSON.stringify(value):value??'';
/** The trigger's fields, each read from its path in the body. */
export function pickValues(t:Step,body:Data):Data {
  const paths:Data=Object.fromEntries((t.accepts||[]).map((f:Data)=>[f.name,f.path||f.name]));
  return Object.fromEntries(inputNames(t).map(name=>[name,plain(getPath(body,paths[name]))]));
}

/** Counts a call and refuses it when the address is over its limit for this minute. */
export async function countCall(db:any,key:string,now:Date) {
  const at=now.toISOString(),minute=at.slice(0,16);
  const counted=await db.prepare(`UPDATE hlp_workflow_hook SET calls=CASE WHEN minute=? THEN calls+1 ELSE 1 END,minute=?,lastCall=?
    WHERE workflow=? AND (minute<>? OR calls<?)`).bind(minute,minute,at,key,minute,CALLS_PER_MINUTE).run();
  if(!counted.meta.changes) refuse(429,`Too many calls. The limit is ${CALLS_PER_MINUTE} a minute`);
}
/** One call to a live or test address. Refusals carry the HTTP status to answer with. */
export async function receiveCall(env:any,call:Call,now:Date):Promise<{runId?:string;duplicate?:boolean;received?:boolean}> {
  const db=env.DB,at=now.toISOString();
  const h=await hookByToken(db,call.token);
  if(!h) return refuse(404,'Unknown webhook address');
  const signature=async()=>signatureState(call.raw,call.signature,(await decryptSecrets(h.sealed,vaultKey(env))).secret||'');
  if(call.test) {
    if(h.listenUntil<=at) return refuse(409,'Not listening. Choose "Listen for a test call" in the trigger settings, then send again.');
    const sample=JSON.stringify({body:readBody(call.raw,call.type),signature:await signature()});
    const kept=await db.prepare("UPDATE hlp_workflow_hook SET sample=?,sampleAt=?,listenUntil='' WHERE workflow=? AND listenUntil=?").bind(sample,at,h.workflow,h.listenUntil).run();
    return kept.meta.changes?{received:true}:refuse(409,'Another test call was received first');
  }
  const w=await db.prepare(`SELECT w.id,w.live,v.graph FROM hlp_workflow w JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=w.live
    WHERE w.id=? AND w.enabled=1 AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)`).bind(h.workflow).first();
  const t=w&&trigger(JSON.parse(w.graph));
  if(t?.mode!=='webhook') return refuse(404,'This webhook is not active');
  if(t.signed&&await signature()!=='valid') return refuse(401,'Missing or wrong signature');
  await countCall(db,h.workflow,now);
  const body=readBody(call.raw,call.type),vars=startInput(t,pickValues(t,body));
  const event=call.eventId.trim()||String(plain(t.eventPath?getPath(body,t.eventPath):''));
  const runId=crypto.randomUUID(),occurrence=event?`hook:${await sha256Hex(event)}`:`hook:${runId}`;
  const started=await record(db,'',w.id,'webhook call',[enrollment(db,w,`input:${w.id}`,occurrence,at,vars,runId)]);
  return started?{runId}:{duplicate:true};
}

/** The raw body, stopping as soon as it is too large whatever size was announced. */
export async function readLimited(req:Request):Promise<string> {
  const tooBig=()=>refuse(413,`Send at most ${BODY_LIMIT/1024} KB`);
  if(Number(req.headers.get('content-length'))>BODY_LIMIT) return tooBig();
  const reader=req.body?.getReader(),decoder=new TextDecoder();
  if(!reader) return '';
  let text='',size=0;
  for(;;) {
    const {done,value}=await reader.read();
    if(done) return text+decoder.decode();
    size+=value.byteLength;
    if(size>BODY_LIMIT) { await reader.cancel().catch(()=>undefined);return tooBig(); }
    text+=decoder.decode(value,{stream:true});
  }
}
