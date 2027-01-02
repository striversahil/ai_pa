import { call } from '../integrations/gateway';
import type { ApflowClient } from '../integrations/gateway/adapters/ap-flow';
import { approved } from '../ap-flow/messaging/service';
import { destination,requireInput as check } from '../ap-flow/messaging/pure';
import { facts } from '../ap-flow/messaging/store';
import { mediaUrl } from '../ap-flow/messaging/documents';
import { createTasksForRule } from '../ops/tasks';
import { notifyAndBroadcast } from '../ops/notify';
import { taskOutput } from './steps';
import { RECIPIENT_MODES, resolveRecipient } from './people';
import { entityType,fieldList,getPath,interpolate,trigger,type Data,type Graph,type Step } from './engine';
import { resolveTypedNode } from './typed-values';
import { resolveFieldSelection } from './expressions';
import { recordFree } from './inputs';

const internal=(n:Step)=>['task','notify'].includes(n.kind);
const clientFor=(g:Graph)=>call<ApflowClient>('ap_flow',{instanceKey:g.account});
export async function employee(db:any,id:string) {
  check(id && await db.prepare('SELECT 1 FROM HumanResourcesMember WHERE id=? AND active=1 AND deleted=0').bind(id).first(),'Select an active employee');
}
/** In the sandbox no connector is reached, so its account, scopes and templates are not checked. */
export async function preparePublication(db:any,g:Graph,sandbox=false) {
  const t=trigger(g),keys=fieldList(t.source);
  const outgoing=g.nodes.filter(n=>['email','whatsapp','campaign'].includes(n.kind));
  for(const n of g.nodes.filter(n=>internal(n)||n.kind==='sla')) {
    if(!n.recipient||n.recipient==='explicit') await employee(db,n.employee);
    else {
      check(RECIPIENT_MODES.includes(n.recipient),'Invalid recipient strategy');
      if(n.recipient==='field') check(n.employeePath,'Map the employee ID');
      if(['assignee','manager','head','departmentHead','taskAssignee'].includes(n.recipient)) check(t.source==='work','This recipient requires a task trigger');
      if(['department','team'].includes(n.recipient)) check(n.department,'Choose a department');
      if(recordFree(t)) check(!['salesperson','owner','recordOwner','region',...(['schedule','webhook'].includes(t.mode)?['actor']:[])].includes(n.recipient),'Without a CRM record, choose a named person, role or department to notify');
      if(n.recipient==='role') check(n.role,'Choose a role');
    }
  }
  if(!outgoing.length||sandbox) return;
  check(g.account,'Choose an AP Flow connection');
  const client=await clientFor(g),{scopes}=await client.ping();
  for(const n of outgoing) {
    const scope=n.kind==='email'?'email:write':n.kind==='campaign'?'campaigns:write':'whatsapp:send';
    check(scopes.includes(scope)||scopes.includes('admin'),`Missing permission: ${scope}`);
    if(n.kind==='email') {check(keys.includes('email')||n.toField,'This source has no email field');continue;}
    if(['quotation','followup','dispatch'].includes(n.purpose)) {
      check(n.purpose==='dispatch'?t.source==='dispatch':t.source==='quotation','Consent purpose does not match the selected CRM record');
      check(!await db.prepare('SELECT 1 FROM hlp_apflow_rule WHERE kind=? AND enabled=1').bind(n.purpose).first(),'Pause the overlapping existing messaging rule first');
    }
    if(n.purpose==='payment') check(t.source==='payments','Payment consent requires the payments source');
    check(n.templateId,'Select an approved template');
    const tpl=await approved(client,n.templateId);
    check(['TEXT','NONE','DOCUMENT'].includes(tpl.header_type) && !JSON.stringify([tpl.buttons,tpl.header_text]).includes('{{'),'Unsupported dynamic header, buttons or media');
    check(tpl.header_type!=='DOCUMENT'||n.kind==='whatsapp'&&['quotation','dispatch'].includes(t.source),'Document needs a quotation or dispatch template send');
    check(tpl.category!=='MARKETING'||n.purpose==='marketing','Marketing template needs marketing consent');
    check(n.kind!=='campaign'||n.purpose==='marketing','Campaign needs marketing consent');
    for(const k of tpl.variables) check(keys.includes(n.mapping?.[k])||/^fixed:.+/.test(n.mapping?.[k]),`Map {{${k}}}`);
    n.template=tpl;
  }
}

// All reads/checks happen before reserving the irreversible send. Never retry an ambiguous submission.
export async function prepareAction(env:any,g:Graph,n:Step,data:Data,run:Data,loopKey='') {
  n=resolveTypedNode(n,data);
  const source=trigger(g).source;
  const entity={entityType:entityType(source),entityId:run.ref};
  const key=`wf-${run.id}-${n.id}${loopKey?'-'+loopKey:''}`;
  if(internal(n)) {
    n={...n,employee:await resolveRecipient(env,n,data,run)};
    await employee(env.DB,n.employee);
    const body=interpolate(n.body,data);
    const title=interpolate(n.title||g.name,data);
    const output:Data={body,employee:n.employee,...(n.kind==='notify'?{title}:{})};
    return {key,recipient:'',channel:n.kind,template:n.kind,output,submit:async()=>{
      if(n.kind==='notify') {
        check(await notifyAndBroadcast(env,[{...entity,employeeId:n.employee,title,body}]),'Notification failed');
        return 'Notified';
      }
      const outcome=await createTasksForRule(env,{...entity,id:key} as any,{id:run.workflow,name:g.name,eventType:'workflow'} as any,
        [{kind:'task',params:{assigneeId:n.employee,title:body,category:n.category||`wf:${run.workflow}:${n.id}`.slice(0,60),
          ...(n.priority?{priority:String(n.priority).toUpperCase()}:{}),dueInHours:n.hours}}]);
      check(outcome.actionIds.length,'Could not assign task');
      const row=await env.DB.prepare(`SELECT id,title,status,assigneeId,dueAt,entityType,entityId FROM core_action WHERE id=?`).bind(outcome.actionIds[0]).first();
      check(row,'Task was assigned but could not be read back');
      Object.assign(output,taskOutput(row,!!outcome.created));
      return `Task ${outcome.actionIds[0]}`;
    }};
  }
  const client=await clientFor(g);
  if(n.kind==='email') {
    const to=String((n.toField?resolveFieldSelection(n.toField,data):data.email)||'').trim().toLowerCase();
    check(/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(to),'Missing or invalid email');
    const body={name:n.label||g.name,to,subject:interpolate(n.subject,data),textBody:interpolate(n.body,data)};
    return {key,recipient:to,channel:'email',template:n.subject||'',submit:async()=>{
      const result=await client.request('POST','email/targeted',{body,idempotencyKey:key});
      check(result.campaign?.id,'Missing campaign receipt');return `email:${result.campaign.id}`;
    }};
  }
  const phone=destination(n.phoneField?resolveFieldSelection(n.phoneField,data):data.phone);
  check(phone,'Missing or invalid WhatsApp phone');
  if(n.purpose==='payment') check(data.overdueAmount>0,'Balance has cleared');
  if(['quotation','followup'].includes(n.purpose)) check(data.status==='sent','Quotation is no longer sent');
  const consent=await env.DB.prepare('SELECT evidence FROM hlp_apflow_consent WHERE phone=? AND kind=?').bind(phone,n.purpose).first();
  check(consent?consent.evidence:source==='payments'&&n.purpose==='payment'&&data.whatsappOptIn,`Consent required: ${n.purpose}`);
  const tpl=await approved(client,n.templateId);
  check(JSON.stringify(tpl)===JSON.stringify(n.template),'Template changed; republish');
  const params=Object.fromEntries(tpl.variables.map(k=>{
    const field=n.mapping[k];
    const value=field.startsWith('fixed:')?field.slice(6):data[field];
    check(String(value??'').trim(),`Missing ${field}`);return [k,String(value)];
  }));
  const window=await client.request('GET','whatsapp/window',{query:{phone:`+${phone}`}});
  check(window.opted_out===false&&destination(window.phone)===phone,'Recipient opted out or unavailable');
  const kind=source==='dispatch'?'dispatch':'quotation';
  const url=tpl.header_type==='DOCUMENT'?await mediaUrl(env,{kind} as any,await facts(env.DB,kind,run.ref)):undefined;
  return {key,recipient:phone,channel:n.kind,template:tpl.name,submit:async()=>{
    if(n.kind==='campaign') {
      const result=await client.request('POST','whatsapp/campaigns',{idempotencyKey:key,body:{name:n.label||g.name,templateId:tpl.id,recipients:[{phone:`+${phone}`,params}],start:true}});
      check(result.campaign?.id,'Missing campaign receipt');return `campaign:${result.campaign.id}`;
    }
    const result=await client.whatsapp.sendTemplate({to:`+${phone}`,templateId:tpl.id,params,mediaUrl:url},key);
    check(result.wamid,'Missing receipt');return String(result.wamid);
  }};
}
