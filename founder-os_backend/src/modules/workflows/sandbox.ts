// Staging runs are real runs, except that whatever would leave the workflow
// (messages, tasks, CRM changes, AI calls) or take time (waits) is written into
// the run's trace instead. Reached only when `isolated(env)` is true.
import { requireInput as check } from '../ap-flow/messaging/pure';
import { destination } from '../ap-flow/messaging/pure';
import { actions,decide,entityType,matches,trigger,type Data,type Graph,type Step } from './engine';
import { aiOptions,flattenAi,validateAiResult } from './model-output';
import { interpolate,resolveFieldSelection } from './expressions';
import { actionContent,simulatedAction,slaPlan } from './steps';
import { calendarData } from './calendar';
import { resolveRecipient } from './people';
import { employee } from './actions';

export type SandboxStep={result:string;port:string;output:Data;vars?:Data};
const said=(text:string)=>`Sandbox · ${text}`;

function sampleAi(n:Step):Data {
  const {labels,outputFields}=aiOptions(n);
  return validateAiResult(n,['classify','decide'].includes(n.operation)?{label:labels[0],confidence:1}
    :n.operation==='extract'?{values:Object.fromEntries(outputFields.map(f=>[f,`Sample ${f}`]))}:{text:'Sample AI text'});
}
async function message(env:any,g:Graph,n:Step,data:Data,now:Date):Promise<SandboxStep> {
  const body=actionContent(n,data),t=trigger(g);
  let to='';
  if(['task','notify'].includes(n.kind)) {
    to=await resolveRecipient(env,n,data);
    await employee(env.DB,to);
  } else if(n.kind==='email') {
    to=String(resolveFieldSelection(n.toField||'email',data)||'').trim();
    check(/^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(to),'Missing or invalid email');
  } else {
    to=destination(resolveFieldSelection(n.phoneField||'phone',data))||'';
    check(to,'Missing or invalid WhatsApp phone');
  }
  const kind={task:'create a task for',notify:'notify',email:'email',whatsapp:'send WhatsApp to',campaign:'start a WhatsApp campaign for'}[n.kind];
  const subject=n.kind==='email'?interpolate(n.subject,data)+' · ':'';
  return {result:said(`would ${kind} ${to}: ${subject}${body}`),port:'next',
    output:simulatedAction({...n,employee:to},body,now,{...data,entityType:entityType(t.source)})};
}

/** The recorded outcome of a step that must not happen here; null = run it normally. */
export async function sandboxStep(env:any,g:Graph,n:Step,data:Data,now:Date):Promise<SandboxStep|null> {
  if(actions.includes(n.kind)) return message(env,g,n,data,now);
  if(n.kind==='wait') {
    const due=decide(g,n,data,now).due.toISOString();
    return {result:said(`would wait until ${due}; continued at once`),port:'next',output:{due}};
  }
  if(n.kind==='wait_event') return matches(n,data,now)?null
    :{result:said('condition not met yet; continued as timed out'),port:'timeout',output:{port:'timeout'}};
  if(n.kind==='sla') {
    const employeeId=await resolveRecipient(env,n,data);
    const headId=n.headAfter?await resolveRecipient(env,{...n,recipient:'head'},data):undefined;
    const plan=slaPlan({...n,employee:employeeId},{...data,headId,...await calendarData(env.DB,n,data)});
    return {result:said(plan.due?`would track the deadline ${plan.due}`:'the task is closed'),port:'next',output:plan};
  }
  if(n.kind==='transition') {
    const id=String(n.taskId?interpolate(String(n.taskId),data):data.id||'').trim();
    check(id,'Missing task ID for transition');
    return {result:said(`would change the task to ${n.to}`),port:'next',output:{id,previous:data.status,status:n.to},
      ...(n.taskId?{}:{vars:{status:n.to}})};
  }
  if(n.kind==='update') {
    const fills=Object.entries(n.fields||{}).map(([k,v])=>`${k}="${interpolate(String(v),data)}"`);
    return {result:said(`would fill if empty on ${n.target}: ${fills.join(', ')}`),port:'next',output:{port:'next'}};
  }
  if(n.kind==='ai') {
    check(interpolate(n.prompt,data).trim(),'AI prompt is empty');
    const result=sampleAi(n);
    return {result:said(`AI ${n.operation} not called; used a sample answer`),port:'next',output:result,vars:flattenAi(n.id,result)};
  }
  return null;
}
