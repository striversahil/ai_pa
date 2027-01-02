import { holidaySet } from '../../automations/human-resources/holidays';
import { kolkataDayString } from '../../shared/ist-time';
import { windows } from '../ops/pilot/simulation';
import { deadline } from '../ops/pilot/policy';
import { requireInput as check } from '../ap-flow/messaging/pure';
import type { Data,Step } from './engine';

export async function calendarData(db:any,n:Step,data:Data) {
  if(!n.clock||n.clock==='continuous') return {};
  const base=Date.parse(data.clockStart||data.createdAt);
  check(Number.isFinite(base),'Missing task start date');
  const start=kolkataDayString(new Date(base)),end=kolkataDayString(new Date(base+89*86400000));
  const off=await holidaySet(start,end);
  let open=n.open,close=n.close;
  if(n.clock==='shift') {
    const member=await db.prepare(`SELECT s.startTime,s.endTime FROM HumanResourcesMember m
      JOIN HumanResourcesShift s ON m.shiftId=s.id AND s.active=1 WHERE m.id=? AND m.active=1 AND m.deleted=0`).bind(data.assigneeId).first();
    check(member,'Assign an active shift before starting this clock');
    open=member.startTime;close=member.endTime;
    const leave=await db.prepare(`SELECT startDate,endDate FROM HumanResourcesLeave WHERE memberId=?
      AND lower(status)='approved' AND deleted=0 AND startDate<=? AND endDate>=?`).bind(data.assigneeId,end,start).all();
    for(let i=0;i<90;i++) {
      const date=kolkataDayString(new Date(base+i*86400000));
      if(leave.results.some((r:Data)=>r.startDate<=date&&r.endDate>=date)) off.add(date);
    }
  }
  return {calendar:{open,close,off:[...off]}};
}

export function timeAt(n:Step,data:Data,minutes:number) {
  const start=Date.parse(data.clockStart||data.createdAt);
  check(Number.isFinite(start),'Task needs a creation timestamp');
  if(!n.clock||n.clock==='continuous') return start+minutes*60000;
  const {open,close,off=[]}=data.calendar||n;
  check(open&&close,'Choose a CRM task or add calendar.open and calendar.close to the test data');
  const hours=windows(start,open,close,new Set(off));
  return deadline(start,minutes,n.clock,{company:hours,shift:hours});
}
