// Pure evaluation. Delivery requires the guarded core transaction, never a route write.
type Clock = 'company' | 'shift' | 'continuous';
export type Window = { start: number; end: number };
export type Calendar = { company: Window[]; shift: Window[] };
type Level = { minutes: number; recipient: 'owner' | 'manager' | 'head' };
type Schedule = { minutes: number; clock: Clock; levels: Level[] };
export type Policy = {
  rule: string; version: number; ownership: 'named'|'shared'|'independent';
  completion: 'manual'|'enquiry.concluded'; team: string; employees: string[];
  assignment: Schedule; completionTime: Schedule;
};
export type Work = {
  key: string; enquiry: string; cycle: string; parent?: string; owner: string|null;
  policy: Policy; phase: 'assignment'|'completion'|'done'|'cancelled';
  created: number; started: number; due: number; finished?: number;
  alerts: {at:number; recipient:Level['recipient']; key:string}[];
};

// Windows are UTC intervals expanded by the calendar provider after time-zone,
// holiday and leave rules. Overlapping windows cannot double count minutes.
export function deadline(start:number, minutes:number, clock:Clock, calendar:Calendar) {
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > 525600 || !Number.isFinite(start))
    throw new Error('Invalid timer');
  let left = 60000 * minutes;
  if (clock === 'continuous' || !left) return start + left;
  let cursor = start;
  for (const w of [...calendar[clock]].sort((a,b) => a.start-b.start)) {
    cursor = Math.max(cursor,w.start);
    if (w.end <= cursor) continue;
    if (w.end-cursor >= left) return cursor + left;
    left -= w.end-cursor;
    cursor = w.end;
  }
  throw new Error('Calendar coverage required');
}

function schedule(w:Work, calendar:Calendar):Work {
  const assignment = w.phase === 'assignment';
  const s = assignment ? w.policy.assignment : w.policy.completionTime;
  if (assignment && s.clock === 'shift') throw new Error('Unclaimed work has no employee shift');
  if (s.minutes <= 0) throw new Error('Positive deadline required');
  const due = deadline(w.started,s.minutes,s.clock,calendar);
  const alerts = s.levels.map((level,index)=>{
    if (assignment && level.recipient==='owner') throw new Error('No owner yet');
    const at = deadline(w.started,s.minutes+level.minutes,s.clock,calendar);
    return {at,recipient:level.recipient,key:JSON.stringify([w.key,w.phase,index])};
  }).sort((a,b)=>a.at-b.at);
  return {...w,due,alerts};
}

export function obligations(policy:Policy,enquiry:string,cycle:string,now:number,calendar:Calendar,
  parents:Record<string,string>={}):Work[] {
  const shared = policy.ownership==='shared';
  const owners = shared ? [null] : [...new Set(policy.employees)];
  if (!policy.team || !enquiry || !cycle || !policy.rule || !owners.length ||
    (!shared && owners.some(o=>!o)) || (policy.ownership==='named' && owners.length!==1))
    throw new Error('Assignment exception');
  return owners.map(owner=>{
    const identity=owner ? ['employee',owner] : ['team',policy.team];
    const key=JSON.stringify([policy.rule,enquiry,cycle,...identity]);
    return schedule({key,policy,enquiry,cycle,parent:parents[owner ?? policy.team],owner,created:now,started:now,
      phase:shared?'assignment':'completion',alerts:[],due:0},calendar);
  });
}

export function claimWork(w:Work,employee:string,eligible:boolean,now:number,calendar:Calendar) {
  if (!eligible || !employee || now<w.created) throw new Error('Claim denied');
  if (w.phase==='completion' && w.owner===employee) return w;
  if (w.phase!=='assignment' || w.owner) throw new Error('Already claimed');
  return schedule({...w,owner:employee,phase:'completion',started:now},calendar);
}

export function closeWork(w:Work,actor:string,event:string,cycle:string,now:number,manager=false):Work {
  if (cycle!==w.cycle || now<w.started || w.finished!==undefined) return w;
  if (event==='cancel' && manager) return {...w,phase:'cancelled',finished:now,alerts:[]};
  if (w.phase!=='completion' || !actor || actor!==w.owner || w.policy.completion!==event) return w;
  return {...w,phase:'done',finished:now,alerts:[]};
}

export function dueAlerts(w:Work, now:number, receipts:Set<string>, recipients:Partial<Record<Level['recipient'],string>>) {
  return w.alerts.filter(a=>a.at<=now && !receipts.has(a.key)).map(a=>{
    const employee=a.recipient==='owner'?w.owner:recipients[a.recipient];
    if (!employee) throw new Error('Missing escalation recipient');
    return {...a,employee};
  });
}
