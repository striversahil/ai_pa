"use client";

import {useState} from "react";
import {Button} from "@/components/ui";
import {simulateSourcing, type PilotRow, type SourcingResult} from "@/ops/api";
import {useRecipients} from "@/ops/useOps";

type Clock="company"|"continuous"|"shift";
type Schedule={minutes:number; clock:Clock; levels:{minutes:number;recipient:string}[]};
function Timer({assignment=false,value,update}:{assignment?:boolean;value:Schedule;update:(v:Schedule)=>void}){
  const levels=value.levels;
  return <fieldset className="space-y-2 rounded-lg border p-3">
    <legend className="px-1 font-semibold">{assignment?"Time to claim":"Time to complete"}</legend>
    <label>Minutes <input type="number" min={1} max={10080} className="w-20" value={value.minutes}
      onChange={e=>update({...value,minutes:Number(e.target.value)})}/></label>
    <select aria-label={assignment?"Claim clock":"Completion clock"} value={value.clock}
      onChange={e=>update({...value,clock:e.target.value as Clock})}>
      <option value="continuous">Elapsed time</option><option value="company">Working hours</option>
      {!assignment && <option value="shift">Employee shift</option>}
    </select>
    <p className="text-xs">Minutes from the deadline. Use a negative number for an early reminder.</p>
    {levels.map((l,i)=><div key={i} className="flex flex-wrap gap-2">
      <select aria-label={"Recipient "+(i+1)} value={l.recipient}
        onChange={e=>update({...value,levels:levels.map((a,j)=>i===j?{...a,recipient:e.target.value}:a)})}>
        {!assignment && <option value="owner">Employee</option>}
        <option value="manager">Manager</option><option value="head">Department head</option>
      </select>
      <input aria-label={"Offset "+(i+1)} className="w-20" type="number" min={-value.minutes} max={10080}
        value={l.minutes} onChange={e=>update({...value,levels:levels.map((a,j)=>i===j?{...a,minutes:Number(e.target.value)}:a)})}/>
      <Button onClick={()=>update({...value,levels:levels.filter((_,j)=>j!==i)})}>Remove</Button>
    </div>)}
    {levels.length<8 && <Button onClick={()=>update({...value,levels:[...levels,{recipient:"manager",minutes:30}]})}>Add reminder</Button>}
  </fieldset>;
}

export function SourcingPolicy({query,selection}:{query:Record<string,unknown>;selection:PilotRow[]}){
  const {data}=useRecipients();
  const [ownership,own]=useState("shared");
  const [employees,assign]=useState<string[]>([]);
  const [completion,complete]=useState("enquiry.concluded");
  const [assignment,setAssignment]=useState<Schedule>({minutes:60,clock:"continuous",levels:[{recipient:"manager",minutes:0}]});
  const [completionTime,setCompletion]=useState<Schedule>({minutes:240,clock:"continuous",levels:[{recipient:"owner",minutes:-30},{recipient:"manager",minutes:15}]});
  const [open,start]=useState("10:00"),[close,end]=useState("18:00");
  const [busy,pending]=useState(false),[error,fail]=useState(false);
  const [report,show]=useState<{key:string;rows:SourcingResult[]}>();
  const policy={ownership,employees,completion,assignment,completionTime};
  const input={...query,policy,open,close,selection:selection.map(({source,version})=>({source,version}))};
  const key=JSON.stringify(input);
  const shared=ownership==="shared";
  async function simulate(){
    pending(true);fail(false);show(undefined);
    try{show({key,rows:(await simulateSourcing(input)).simulation.results});}
    catch{fail(true);}finally{pending(false);}
  }
  const fmt=(n:number)=>new Date(n).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"});
  return <section className="space-y-3 border-t pt-3">
    <h3 className="font-semibold">Assignment and escalation preview</h3>
    <div className="flex flex-wrap gap-4">
      <label>Ownership <select value={ownership} onChange={e=>{own(e.target.value);assign([]);}}>
        <option value="shared">Shared procurement queue</option><option value="named">One employee</option>
        <option value="independent">Independent tasks</option>
      </select></label>
      <label>Completion <select value={completion} onChange={e=>complete(e.target.value)}>
        <option value="enquiry.concluded">Employee concludes sourcing</option><option value="manual">Manual confirmation</option>
      </select></label>
    </div>
    {!shared && <label className="block">Proposed employees
      <select className="block" multiple={ownership==="independent"} value={ownership==="independent"?employees:employees[0]||""}
        onChange={e=>assign(Array.from(e.currentTarget.selectedOptions,o=>o.value).filter(Boolean))}>
        {ownership==="named" && <option value="">Select employee</option>}
        {data?.people.map(({employee:p})=><option key={p.id} value={p.id}>{p.displayName || p.name}</option>)}
      </select></label>}
    <div className="grid gap-3 md:grid-cols-2">
      {shared && <Timer assignment value={assignment} update={setAssignment}/>}
      <Timer value={completionTime} update={setCompletion}/>
    </div>
    {(assignment.clock==="company"||completionTime.clock==="company") && <div>
      <label>Opens <input type="time" value={open} onChange={e=>start(e.target.value)}/></label>
      <label> Closes <input type="time" value={close} onChange={e=>end(e.target.value)}/></label>
    </div>}
    <p className="text-xs">IST. Working calendars exclude Sundays and holidays. Shift previews count approved leave as full days. Shared tasks show the claim deadline until someone claims them.</p>
    <Button disabled={busy||!selection.length||(!shared&&!employees.length)||employees.length>20} onClick={simulate}>Recheck and preview ({selection.length})</Button>
    {error && <p role="alert">Check the deadline, reminder offsets and employee selection, then retry.</p>}
    {report?.key===key && <div role="status" className="space-y-2">
      {report.rows.map((r,i)=><div key={i} className="rounded-lg border p-3">
        <strong>#{selection.find(x=>x.source===r.source)?.sequence} · {r.status}</strong>
        {r.owner && <span> · {data?.people.find(p=>p.employee.id===r.owner)?.employee.name}</span>}
        {r.due && <p>{r.phase==="assignment"?"Claim":"Finish"} by {fmt(r.due)}</p>}
        {r.alerts?.map((a,j)=><p key={j}>{a.recipient} · {fmt(a.at)}</p>)}
      </div>)}
    </div>}
  </section>;
}
