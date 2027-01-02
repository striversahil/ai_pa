"use client";
import { useId } from 'react';
import { useLiveQuery } from '@/hooks/useLiveData';
import { getStageValues,type Library,type Step } from '@/integrations/workflows';
import { INTERVALS,everyText,hasStageMoves } from '@/integrations/workflow-triggers';
import type { Patch } from './WorkflowConditions';
import { inputClass as input,selectClass as select } from './gateway-ui';

/** When a scheduled workflow runs. All times are IST. */
export function ScheduleFields({n,patch}:{n:Step;patch:Patch}) {
  const repeat=String(n.repeat||'');
  const field=(key:string,label:string,placeholder:string,type='text')=><label>{label}<input className={input} type={type} placeholder={placeholder} value={String(n[key]??'')} onChange={e=>patch({[key]:e.target.value})}/></label>;
  return <>
    <label>Repeat<select className={select} value={repeat} onChange={e=>{
      const next=e.target.value||undefined;
      patch({repeat:next,...(next==='interval'?{every:n.every||60}:{times:n.times||'10:00'}),...(next==='monthly'?{dates:n.dates||'1'}:{days:n.days||'123456'})});
    }}><option value="">At set times on chosen days</option><option value="interval">Every few minutes or hours</option><option value="monthly">On dates of the month</option></select></label>
    {repeat==='interval'?<>
      <label>Run every<select className={select} value={Number(n.every)||60} onChange={e=>patch({every:Number(e.target.value)})}>{INTERVALS.map(m=><option key={m} value={m}>{everyText(m)}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-2">{field('opens','From · IST (optional)','','time')}{field('closes','Until · IST (optional)','','time')}</div>
    </>:<>{repeat==='monthly'&&field('dates','Dates, separated by commas','1,15')}{field('times','Times · IST, separated by commas','10:00,16:00')}</>}
    {repeat==='monthly'?<p>Months without a chosen date are skipped.</p>:<div className="flex flex-wrap gap-2">{'SMTWTFS'.split('').map((day,i)=>{
      const on=!!n.days?.includes(String(i));
      return <button key={i} type="button" className={`size-7 rounded-full ${on?'bg-indigo-600 text-white':'bg-[var(--bg-input)]'}`} aria-label={['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][i]} aria-pressed={on} onClick={()=>patch({days:on?n.days?.replace(String(i),''):(n.days||'')+i})}>{day}</button>;
    })}</div>}
  </>;
}

/** Limits a change trigger to one move, such as Pending to Rates received. */
export function StageMoveFields({n,patch,library}:{n:Step;patch:Patch;library:Library}) {
  const id=useId(),source=String(n.source||''),field=String(n.field||''),offered=hasStageMoves(library,source,field);
  const values=useLiveQuery(()=>offered&&library.root!==false?getStageValues(source,field):Promise.resolve([] as string[]),{events:[],deps:[source,field,offered]});
  if(!offered) return null;
  const box=(key:'fromValue'|'toValue',label:string)=><label>{label}<input className={input} list={id} placeholder="Any value" value={String(n[key]||'')} onChange={e=>patch({[key]:e.target.value,includeCreated:false})}/></label>;
  return <><div className="grid grid-cols-2 gap-2">{box('fromValue','Moves from')}{box('toValue','Moves to')}</div>
    <datalist id={id}>{(values.data||[]).map(v=><option key={v} value={v}/>)}</datalist>
    <p>Leave both empty to run on every change. A move counts even if the record moves on again before the workflow starts.</p></>;
}
