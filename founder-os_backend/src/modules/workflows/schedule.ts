// When a scheduled workflow is due next. All times are IST.
// mirror: founder-os_frontend/src/integrations/workflow-triggers.ts INTERVALS
import { kolkataDayString } from '../../shared/ist-time';
import { requireInput as check } from '../ap-flow/messaging/pure';
import type { Step } from './registry';

const time=/^([01]\d|2[0-3]):[0-5]\d$/;
/** Minutes between runs. Each divides a day, so slots fall at the same times daily. */
export const INTERVALS=[5,10,15,20,30,60,120,180,240,360,720];
const minutes=(t:string)=>Number(t.slice(0,2))*60+Number(t.slice(3));
const list=(text:unknown)=>String(text??'').split(',').map(s=>s.trim());

/** No `repeat` means set times on chosen weekdays, as every older schedule has. */
export function validateSchedule(t:Step) {
  const interval=t.repeat==='interval',monthly=t.repeat==='monthly';
  check(!t.repeat||interval||monthly,'Choose how the schedule repeats');
  if(interval) {
    check(INTERVALS.includes(t.every),'Choose an interval from the list');
    check([t.opens,t.closes].every(v=>!v||time.test(v)),'Use HH:mm for the daily window');
    check(minutes(t.opens||'00:00')<minutes(t.closes||'23:59'),'The daily window must start before it ends');
  } else check(typeof t.times==='string'&&list(t.times).every(s=>time.test(s)),'Use comma-separated HH:mm slots');
  if(monthly) check(list(t.dates).every(d=>/^\d{1,2}$/.test(d)&&Number(d)>=1&&Number(d)<=31),'Use dates 1–31, separated by commas');
  else check(/^[0-6]+$/.test(t.days),'Choose weekdays');
}
function times(n:Step):string[] {
  if(n.repeat!=='interval') return list(n.times).sort();
  const out:string[]=[];
  for(let m=minutes(n.opens||'00:00');m<=minutes(n.closes||'23:59');m+=n.every)
    out.push(`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`);
  return out;
}
export function nextSlot(n:Step,after:Date) {
  const monthly=n.repeat==='monthly',dates=list(n.dates).map(Number),slots=times(n);
  // 62 days always reach the next 31st; a weekday comes round within 7.
  for(let offset=0;offset<=(monthly?62:7);offset++) {
    const day=kolkataDayString(new Date(after.getTime()+offset*86400000));
    if(monthly?!dates.includes(Number(day.slice(8))):!n.days.includes(String(new Date(day).getUTCDay()))) continue;
    for(const t of slots) {
      const at=new Date(`${day}T${t}:00+05:30`);
      if(at>after) return at.toISOString();
    }
  }
  throw new Error('No scheduled slot');
}
