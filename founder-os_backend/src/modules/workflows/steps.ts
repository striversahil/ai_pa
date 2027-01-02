import { requireInput as check } from '../ap-flow/messaging/pure';
import { getPath,interpolate } from './expressions';
import type { Data,Step } from './engine';
import { timeAt } from './calendar';

// Branches are exclusive. A join continues the branch actually taken;
// append and match combine snapshots already produced on that path.
export function mergeOutput(n:Step,data:Data) {
  if(n.mode==='branch') return {port:'next'};
  const left=getPath(data,n.left),right=getPath(data,n.right);
  check(Array.isArray(left)&&Array.isArray(right),'Merge needs two upstream arrays');
  check(left.length+right.length<=100,'Merge accepts up to 100 records');
  const records=n.mode==='append'?[...left,...right]:n.mode==='position'?left.map((a,index)=>({left:a,right:right[index]??null})):left.flatMap(a=>{
    const key=getPath(a,n.field);
    if(key==null||key==='') return [];
    return right.filter(b=>getPath(b,n.rightField||n.field)===key).map(b=>({left:a,right:b}));
  });
  check(records.length<=100,'Merge produced more than 100 rows. Narrow the match.');
  return {records,count:records.length};
}

export function validateExtra(n:Step,source:string) {
  for(const [value,max] of [[n.expires,525600],[n.retries,5],[n.retryMinutes,1440]]) {
    if(value!=null) check(Number.isInteger(value)&&value>=0&&value<=max,`Invalid retry or timeout on ${n.label||n.kind}`);
  }
  if(n.kind==='merge') {
    check(['branch','append','match','position'].includes(n.mode),'Choose a merge strategy');
    if(n.mode!=='branch') check([n.left,n.right].every(p=>typeof p==='string'&&/^nodes\.[\w-]+\.records$/.test(p)),'Choose two upstream outputs');
    if(n.mode==='match') check(typeof n.field==='string'&&n.field.trim(),'Enter a match field');
  }
  if(n.kind!=='sla') return;
  check(source==='work','SLA requires the work (CRM tasks) trigger');
  check(!n.clock||['continuous','company','shift'].includes(n.clock),'Invalid SLA calendar');
  if(n.clock==='company') check(n.open&&n.close&&n.open!==n.close,'Set company opening and closing times');
  if(n.ackMinutes) check(Number.isSafeInteger(n.ackMinutes)&&n.ackMinutes>0&&n.ackMinutes<=525600,'Invalid acknowledgement time');
  if(n.ackBody) check(typeof n.ackBody==='string'&&n.ackBody.length<=1000,'Enter the acknowledgement template');
  if(n.headAfter) check(Number.isSafeInteger(n.headAfter)&&n.headAfter>n.after,'Head escalation must follow manager escalation');
  if(n.head) check(typeof n.head==='string'&&n.head.length<=1000,'Enter the head escalation template');
  check([n.before,n.after,n.minutes].every(m=>Number.isSafeInteger(m)&&m>=0&&m<=525600)&&n.after>0,'Check SLA offsets in minutes');
  check([n.reminder,n.breach,n.escalation].every(s=>typeof s==='string'&&s.trim()&&s.length<=1000),'Enter all three SLA templates');
}

export function taskOutput(row:Data,created:boolean) {
  return {...row,employee:row.assigneeId,body:row.title,created};
}
export function simulatedAction(n:Step,body:string,now:Date,state:Data):Data {
  if(n.kind==='task') return taskOutput({id:`preview-${n.id}-${state.index??0}`,status:'OPEN',title:body.trim().slice(0,200),
    assigneeId:n.employee,entityId:state.id,entityType:state.entityType,
    dueAt:n.hours>0?new Date(+now+Math.min(n.hours,8760)*3600000).toISOString():null},true);
  return n.kind==='notify'?{body,employee:n.employee,...(n.title?{title:interpolate(n.title,state)}:{})}:{port:'next'};
}

export function aggregate(n:Step,state:Data) {
  const rows=getPath(state,n.items);
  check(Array.isArray(rows)&&rows.length<=1000,'Choose an array of up to 1,000 records');
  const groups=new Map<string,Data>();
  for(const row of rows) {
    const key=n.field?getPath(row,n.field):'All';
    check(key!=null&&typeof key!=='object','Missing grouping field');
    const group=groups.get(String(key))||{key,count:0,total:0,records:[]};
    group.count++;group.records.push(row);
    if(n.amountField) group.total+=Number(getPath(row,n.amountField));
    check(Number.isFinite(group.total),'Expected numeric amounts');
    groups.set(String(key),group);
  }
  const records=Array.from(groups.values());
  return {records,count:records.length};
}

export function slaPlan(n:Step,data:Data) {
  if(!['OPEN','ACKNOWLEDGED','IN_PROGRESS','BLOCKED'].includes(data.status)) return {due:'',alerts:[],ackDue:'',status:'closed',done:[] as string[]};
  const due=n.minutes?timeAt(n,data,n.minutes):Date.parse(data.dueAt);
  check(Number.isFinite(due),'Task has no valid due date. Set a deadline in minutes.');
  const at=(minutes:number)=>new Date((n.minutes&&n.minutes+minutes>=0?timeAt(n,data,n.minutes+minutes):due+minutes*60000)+(data.pausedMs||0)).toISOString();
  const ackDue=n.ackMinutes?new Date(timeAt(n,data,n.ackMinutes)+(data.pausedMs||0)).toISOString():'';
  const alerts=['reminder','breach','escalation',...(n.headAfter?['head']:[])].map((stage,i)=>({
    stage,at:at([-n.before,0,n.after,n.headAfter][i]),employee:i===3?data.headId:i===2?n.employee:data.assigneeId,
    body:interpolate(n[stage]||n.escalation,{...data,dueAt:at(0)}),
  })).filter(a=>a.stage!=='reminder'||n.before>0);
  if(ackDue&&data.status==='OPEN') alerts.push({stage:'acknowledgement',at:ackDue,employee:n.employee,
    body:interpolate(n.ackBody||'Not acknowledged: {{title}}',{...data,dueAt:ackDue})});
  alerts.sort((a,b)=>a.at.localeCompare(b.at));
  return {due:at(0),alerts,ackDue,status:'active',done:[] as string[]};
}

export function describeMerge(out:Data) {
  return out.records?`Merged ${out.count} record(s)`:'Branches joined';
}
