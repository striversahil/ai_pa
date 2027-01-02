// Form triggers: a form designed in the trigger settings, for people signed in to the CRM.
import type { MeResponse } from '../auth/types';
import { record } from '../ap-flow/messaging/audit';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { isolated } from '../integrations/gateway/adapters/ap-flow';
import { permit } from './access';
import { refuse } from './hooks';
import { startInput } from './inputs';
import { trigger,type Data } from './registry';
import { enrollment } from './runner';

async function liveForm(db:any,id:string) {
  const w=await db.prepare(`SELECT w.id,w.name,w.live,v.graph FROM hlp_workflow w JOIN hlp_workflow_version v ON v.workflow=w.id AND v.revision=w.live
    WHERE w.id=? AND w.enabled=1 AND NOT EXISTS(SELECT 1 FROM hlp_workflow_archive a WHERE a.workflow=w.id)`).bind(id).first();
  const t=w&&trigger(JSON.parse(w.graph));
  return t?.mode==='form'?{w,t}:refuse(404,'This form is not open. It may be paused or not published yet.');
}
/** Only what the person filling it in needs; the steps and examples stay private. */
export async function formView(env:any,id:string) {
  const {w,t}=await liveForm(env.DB,id);
  return {title:t.formTitle||w.name,text:t.formText||'',button:t.formButton||'',sandbox:isolated(env),
    fields:(t.accepts as Data[]).map(({name,label,type,required,options})=>({name,label,type,required,options}))};
}
export async function submitForm(env:any,me:MeResponse,id:string,input:Data,now:Date) {
  permit(!me.actingAs);
  const {w,t}=await liveForm(env.DB,id),key=String(input.key||''),actor=me.user.id,runId=crypto.randomUUID();
  check(/^[\w-]{8,80}$/.test(key),'Reload the form and try again');
  const vars={...startInput(t,input.input),'input.submittedBy':me.user.name||me.user.email||actor,actorId:actor};
  // The key is made when the form opens, so a double click or a retry is one submission.
  const started=await record(env.DB,actor,id,'form submission',[enrollment(env.DB,w,`input:${id}`,`form:${actor}:${key}`,now.toISOString(),vars,runId)]);
  return {done:t.formDone||'',...(started?{runId}:{duplicate:true})};
}
