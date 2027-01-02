import { requireInput as check } from '../ap-flow/messaging/pure';
import { getPath,interpolate } from './expressions';
import type { Data,Step } from './engine';
import { timeAt } from './calendar';
import { isExpressionValue,resolveTypedNode } from './typed-values';

// Branches are exclusive. A join continues the branch actually taken;
// append and match combine snapshots already produced on that path.
export function mergeOutput(n:Step,data:Data) {
  if(n.mode==='branch') return {port:'next'};
  let left=getPath(data,n.left),right=getPath(data,n.right);
  if(left===undefined&&n.mode==='append') left=[];
  if(right===undefined&&n.mode==='append') right=[];
  check(Array.isArray(left)&&Array.isArray(right),'Merge needs two upstream arrays');
  check(left.length+right.length<=100,'Merge accepts up to 100 records');
  const mode=n.mode||'match';
  let records:Data[];
  if(mode==='append') records=[...left,...right];
  else if(mode==='position') records=Array.from({length:Math.max(left.length,right.length)},(_,index)=>({left:left[index]??null,right:right[index]??null}));
  else if(mode==='combine') {
    // Combine selected fields from left/right into one row (duplicates resolved by policy).
    const fields=Object.entries(n.fields||{}).length?Object.keys(n.fields||{}):[...new Set([...left,...right].flatMap(x=>Object.keys(x||{})))];
    const rows=Math.max(left.length,right.length);
    check(rows>0,'Choose arrays to combine');
    records=Array.from({length:rows},(_,i)=>{
      const out:Data={};const a=left[i]||{},b=right[i]||{};
      for(const key of fields) {
        const inLeft=a[key]!==undefined,inRight=b[key]!==undefined;
        if(inLeft) out[key]=a[key];
        else if(inRight) out[key]=b[key];
        if(inLeft&&inRight&&n.duplicate==='rename') out[`right_${key}`]=b[key];
        // keep and drop both retain the left value; drop simply omits the duplicate right field.
      }
      return out;
    });
  } else if(mode==='match') {
    const duplicate=n.duplicate||'all';
    records=left.flatMap(a=>{
      const key=getPath(a,n.field);
      if(key==null||key==='') return [];
      const matches=right.filter(b=>getPath(b,n.rightField||n.field)===key);
      if(duplicate==='first'&&matches.length) return [{left:a,right:matches[0]}];
      if(duplicate==='drop'&&matches.length!==1) return [];
      return matches.map(b=>({left:a,right:b}));
    });
    if(duplicate==='right') {
      const seen=new Set<string>();
      records=records.filter(r=>{const k=String(getPath(r.right,n.rightField||n.field));if(seen.has(k))return false;seen.add(k);return true;});
    }
  } else {
    check(false,'Choose a merge strategy');
    records=[];
  }
  const limit=Math.min(1000,Math.max(1,Number(n.limit||100)));
  check(records.length<=limit,`Merge produced more than ${limit} rows. Narrow the match.`);
  return {records,count:records.length,leftCount:left.length,rightCount:right.length,port:'next'};
}

export function validateExtra(n:Step,source:string) {
  for(const [value,max] of [[n.expires,525600],[n.retries,5],[n.retryMinutes,1440]]) {
    if(value!=null) check(isExpressionValue(value)||(Number.isInteger(value)&&value>=0&&value<=max),`Invalid retry or timeout on ${n.label||n.kind}`);
  }
  if(n.kind==='merge') {
    check(['branch','append','match','position','combine'].includes(n.mode),'Choose a merge strategy');
    if(n.mode!=='branch') check([n.left,n.right].every(p=>typeof p==='string'&&/^nodes\.[\w-]+\.records$/.test(p)),'Choose two upstream outputs');
    if(n.mode==='match') check(typeof n.field==='string'&&n.field.trim(),'Enter a match field');
    if(n.mode==='combine'&&n.duplicate!==undefined) check(['keep','drop','rename'].includes(n.duplicate),'Choose duplicate field handling');
    if(n.duplicate!==undefined&&!['all','first','drop','right','keep','rename'].includes(n.duplicate)) check(false,'Choose duplicate handling');
  }
  if(n.kind!=='sla') return;
  check(source==='work','SLA requires the work (CRM tasks) trigger');
  check(!n.clock||['continuous','company','shift'].includes(n.clock),'Invalid SLA calendar');
  if(n.clock==='company') check(n.open&&n.close&&n.open!==n.close,'Set company opening and closing times');
  const typedOk=(v:unknown,min:number,max:number)=>isExpressionValue(v)||(Number.isSafeInteger(v)&&Number(v)>=min&&Number(v)<=max);
  if(n.ackMinutes) check(typedOk(n.ackMinutes,1,525600),'Invalid acknowledgement time');
  if(n.ackBody) check(typeof n.ackBody==='string'&&n.ackBody.length<=1000,'Enter the acknowledgement template');
  if(n.headAfter) check(isExpressionValue(n.headAfter)||isExpressionValue(n.after)||Number(n.headAfter)>Number(n.after),'Head escalation must follow manager escalation');
  if(n.head) check(typeof n.head==='string'&&n.head.length<=1000,'Enter the head escalation template');
  check([n.before,n.after,n.minutes].every(m=>typedOk(m,0,525600))&&(isExpressionValue(n.after)||n.after>0),'Check SLA offsets in minutes');
  check([n.reminder,n.breach,n.escalation].every(s=>typeof s==='string'&&s.trim()&&s.length<=1000),'Enter all three SLA templates');
}

export function taskOutput(row:Data,created:boolean) {
  return {...row,employee:row.assigneeId,body:row.title,created};
}
/** The text a message, task or notification carries, with its template filled in. */
export function actionContent(n:Step,state:Data) {
  const values:Data={...state};
  for(const key of n.template?.variables||[]) {
    const field=String(n.mapping?.[key]||'');
    values[key]=field.startsWith('fixed:')?field.slice(6):getPath(state,field);
  }
  return interpolate(n.template?.body_text||n.body||n.templateId||'Choose template',values);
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
  const fields=[n.field,...(Array.isArray(n.groupFields)?n.groupFields:[])].filter(Boolean) as string[];
  const unique=n.uniqueField?new Set<string>():null;
  const groups=new Map<string,Data>();
  for(const row of rows) {
    if(unique&&n.uniqueField) {
      const v=String(getPath(row,n.uniqueField)??'');
      if(unique.has(v)) continue;unique.add(v);
    }
    const values=fields.map(f=>{const v=getPath(row,f);check(v!=null&&typeof v!=='object',`Missing grouping field ${f}`);return v;});
    const key=fields.length?(fields.length===1?String(values[0]):JSON.stringify(values)):'All';
    const group=groups.get(key)||{key,values,count:0,total:0,min:null,max:null,average:0,records:[]};
    group.count++;group.records.push(row);
    if(n.amountField) {
      const amount=Number(getPath(row,n.amountField));check(Number.isFinite(amount),'Expected numeric amounts');
      group.total+=amount;group.min=group.min===null?amount:Math.min(group.min,amount);
      group.max=group.max===null?amount:Math.max(group.max,amount);group.average=group.total/group.count;
    }
    groups.set(key,group);
  }
  const records=Array.from(groups.values()).sort((a,b)=>b.total-a.total||b.count-a.count);
  return {records,count:records.length,rows:rows.length};
}

export function slaPlan(n:Step,data:Data) {
  n=resolveTypedNode(n,data);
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
