import { holidaySet } from '../../../automations/human-resources/holidays';
import { obligations, type Calendar, type Policy, type Window } from './policy';

const day = 86400000, minute = 60000, ist = 330 * minute;
function date(ms:number) { return new Date(ms+ist).toISOString().slice(0,10); }
function parseTime(time:string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Invalid preview');
  return Number(time.slice(0,2))*60+Number(time.slice(3));
}

// Founder OS stores shift times in IST. Work windows are UTC and half-open.
// Split overnight shifts so a holiday or absence applies on its own date.
export function windows(now:number,start:string,end:string,off:Set<string>) {
  const a=parseTime(start), b=parseTime(end);
  if (a===b) throw new Error('Invalid preview');
  const midnight=Math.floor((now+ist)/day)*day-ist;
  const result:Window[]=[];
  for(let i=0;i<90;i++) {
    const base=midnight+i*day;
    if(new Date(base+ist).getUTCDay()===0 || off.has(date(base))) continue;
    if (b<a && b>0) result.push({start:base,end:base+b*minute});
    result.push({start:base+a*minute,end:base+(b<a?day:b*minute)});
  }
  return result;
}

function numberIn(n:unknown, min:number, max:number) {
  return typeof n==='number' && Number.isSafeInteger(n) && n>=min && n<=max;
}

export function readPolicy(input:any):Policy {
  const bad = () => { throw new Error('Invalid preview'); };
  if (!input || !['shared','named','independent'].includes(input.ownership) ||
    !['manual','enquiry.concluded'].includes(input.completion) || !Array.isArray(input.employees) ||
    input.employees.length>20 || input.employees.some((e:unknown)=>typeof e!=='string' || !e.trim() || e.length>120) ||
    new Set(input.employees).size!==input.employees.length ||
    (input.ownership==='shared'?input.employees.length!==0:input.ownership==='named'?input.employees.length!==1:!input.employees.length)) bad();
  for (const schedule of [input.assignment,input.completionTime]) {
    if (!schedule || !numberIn(schedule.minutes,1,10080) ||
      !['company','shift','continuous'].includes(schedule.clock) ||
      !Array.isArray(schedule.levels) || schedule.levels.length>8) bad();
    for (const level of schedule.levels) {
      if (!level || !numberIn(level.minutes,-schedule.minutes,10080) ||
        !['manager','head','owner'].includes(level.recipient) ||
        (schedule===input.assignment && level.recipient==='owner')) bad();
    }
  }
  if (input.assignment.clock==='shift') bad();
  return {rule:'procurement.sourcing',version:1,team:'procurement',ownership:input.ownership,
    employees:input.employees,completion:input.completion,assignment:input.assignment,completionTime:input.completionTime};
}

export async function simulate(db:D1Database,input:any,rows:any[],now=Date.now()) {
  const p=readPolicy(input.policy);
  if ([p.assignment.clock,p.completionTime.clock].includes('company')) {
    if (parseTime(input.open)===parseTime(input.close)) throw new Error('Invalid preview');
  }
  const selected=input.selection;
  if (!Array.isArray(selected) || selected.length>25 || selected.some(x=>!x || typeof x.source!=='string' ||
    typeof x.version!=='string' || !x.version)) throw new Error('Invalid preview');
  const result:any[]=[];
  const eligible = new Map<string,any>();
  for (const x of selected) {
    const row=rows.find(r=>r.source===x.source);
    if (!row || row.version!==x.version) result.push({source:x.source,status:'stale'});
    else if (eligible.has(row.enquiry) || row.status==='same current request') result.push({source:x.source,status:'duplicate'});
    else eligible.set(row.enquiry,row);
  }
  const assignment=p.ownership==='shared';
  const clock=(assignment?p.assignment:p.completionTime).clock;
  const start=date(now),end=date(now+89*day);
  if (!eligible.size) return {at:now,results:result};
  const off=clock==='continuous'?new Set<string>():await holidaySet(start,end);
  const company=clock==='company'?windows(now,input.open,input.close,off):[];
  const ids=p.employees;
  const marks=ids.map(()=>'?').join(',');
  const staff=ids.length?(await db.prepare(`SELECT m.id,s.startTime,s.endTime FROM HumanResourcesMember m
    LEFT JOIN HumanResourcesShift s ON s.id=m.shiftId AND s.active=1
    WHERE m.deleted=0 AND m.active=1 AND m.id IN (${marks})`).bind(...ids).all<any>()).results:[];
  const leave=clock==='shift' && ids.length?(await db.prepare(`SELECT memberId,startDate,endDate FROM HumanResourcesLeave
    WHERE deleted=0 AND lower(status)='approved' AND startDate<=? AND endDate>=?
    AND memberId IN (${marks})`).bind(end,start,...ids).all<any>()).results:[];
  for (const owner of assignment?[null]:ids) {
    const member=staff.find(m=>m.id===owner);
    const cal:Calendar={company,shift:[]};
    if (clock==='shift' && member?.startTime && member.endTime) {
      const absent=new Set(off);
      for(let i=0;i<90;i++){
        const key=date(now+i*day);
        if (leave.some(l=>l.memberId===owner && l.startDate<=key && key<=l.endDate)) absent.add(key);
      }
      cal.shift=windows(now,member.startTime,member.endTime,absent);
    }
    for (const row of eligible.values()) {
      const source=row.source;
      if (owner && !member) { result.push({source,owner,status:'unavailable employee'}); continue; }
      try {
        const [work]=obligations({...p,employees:owner?[owner]:[]},row.enquiry,row.version,now,cal);
        result.push({source,owner,status:'proposed',phase:work.phase,due:work.due,alerts:work.alerts.map(({at,recipient})=>({at,recipient}))});
      } catch { result.push({source,owner,status:'calendar review required'}); }
    }
  }
  return {at:now,results:result};
}
