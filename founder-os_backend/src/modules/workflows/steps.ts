import { requireInput as check } from '../ap-flow/messaging/pure';
import { getPath,interpolate } from './expressions';
import type { Data,Step } from './engine';

// Branches are exclusive. A join continues the branch actually taken;
// append and match combine snapshots already produced on that path.
export function mergeOutput(n:Step,data:Data) {
  if(n.mode==='branch') return {port:'next'};
  const left=getPath(data,n.left),right=getPath(data,n.right);
  check(Array.isArray(left)&&Array.isArray(right),'Merge needs two upstream arrays');
  check(left.length+right.length<=100,'Merge accepts up to 100 records');
  const records=n.mode==='append'?[...left,...right]:left.flatMap(a=>{
    const key=getPath(a,n.field);
    if(key==null||key==='') return [];
    return right.filter(b=>getPath(b,n.field)===key).map(b=>({left:a,right:b}));
  });
  check(records.length<=100,'Merge produced more than 100 rows. Narrow the match.');
  return {records,count:records.length};
}

export function validateExtra(n:Step,source:string) {
  if(n.kind==='merge') {
    check(['branch','append','match'].includes(n.mode),'Choose a merge strategy');
    if(n.mode!=='branch') check([n.left,n.right].every(p=>typeof p==='string'&&/^nodes\.[\w-]+\.records$/.test(p)),'Choose two upstream outputs');
    if(n.mode==='match') check(typeof n.field==='string'&&n.field.trim(),'Enter a match field');
  }
  if(n.kind!=='sla') return;
  check(source==='work','SLA requires the work (CRM tasks) trigger');
  check([n.before,n.after,n.minutes].every(m=>Number.isSafeInteger(m)&&m>=0&&m<=525600)&&n.after>0,'Check SLA offsets in minutes');
  check([n.reminder,n.breach,n.escalation].every(s=>typeof s==='string'&&s.trim()&&s.length<=1000),'Enter all three SLA templates');
}

export function slaPlan(n:Step,data:Data) {
  if(!['OPEN','ACKNOWLEDGED','IN_PROGRESS','BLOCKED'].includes(data.status)) return {due:'',alerts:[]};
  const due=n.minutes?Date.parse(data.createdAt)+n.minutes*60000:Date.parse(data.dueAt);
  check(Number.isFinite(due),'Task has no valid due date. Set a deadline in minutes.');
  const at=(minutes:number)=>new Date(due+minutes*60000).toISOString();
  const alerts=['reminder','breach','escalation'].map((stage,i)=>({
    stage,at:at([-n.before,0,n.after][i]),employee:i===2?n.employee:data.assigneeId,
    body:interpolate(n[stage],{...data,dueAt:at(0)}),
  })).filter(a=>a.stage!=='reminder'||n.before>0);
  return {due:at(0),alerts};
}

export function describeMerge(out:Data) {
  return out.records?`Merged ${out.count} record(s)`:'Branches joined';
}
