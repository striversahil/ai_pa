"use client";
import type { Library,Step } from '@/integrations/workflows';
import { eventNames } from '@/integrations/workflow-triggers';
import type { Patch } from './WorkflowConditions';
import { ExpressionField } from './WorkflowMapping';
import { inputClass as input,selectClass as select } from './gateway-ui';

type Named={name:string;value:string;type?:string};
type Declared=NonNullable<Library['workflows'][number]['accepts']>;
type Props={n:Step;patch:Patch;library:Library;fields:string[]};
const OUTPUT_TYPES=['text','numeric','boolean','json'];

export function RowsEditor({rows,onChange,fields,addLabel}:{rows:Named[];onChange:(rows:Named[])=>void;fields?:string[];addLabel:string}) {
  return <div className="space-y-2">
    {(rows||[]).map((row,i)=><div key={i} className="space-y-1 border-l-2 border-indigo-400 pl-2">
      <input aria-label="Name" className={input} placeholder="name" value={row.name} onChange={e=>onChange(rows.map((r,idx)=>idx===i?{...r,name:e.target.value}:r))}/>
      <ExpressionField label="Value" value={row.value} change={value=>onChange(rows.map((r,idx)=>idx===i?{...r,value}:r))}/>
      {addLabel==='output'&&<select aria-label="Output type" className={select} value={row.type||'text'} onChange={e=>onChange(rows.map((r,idx)=>idx===i?{...r,type:e.target.value}:r))}>{OUTPUT_TYPES.map(k=><option key={k} value={k}>{k}</option>)}</select>}
      <button className="text-[10px] text-rose-500" onClick={()=>onChange(rows.filter((_,idx)=>idx!==i))}>Remove</button>
    </div>)}
    <button className="font-semibold text-indigo-500" onClick={()=>onChange([...rows,{name:'',value:''}])}>+ {addLabel}</button>
    {!!fields?.length&&<div className="flex flex-wrap gap-1">{fields.map(f=><button key={f} className="rounded bg-indigo-500/10 px-1.5 py-1 text-[10px]" onClick={()=>onChange([...rows,{name:f.replace(/\W/g,'_').slice(0,30),value:`{{${f}}}`}])}>+ {f}</button>)}</div>}
  </div>;
}
/** One box per value the other workflow asks for; blank ones are not sent. */
function DeclaredValues({rows,declared,onChange}:{rows:Named[];declared:Declared;onChange:(rows:Named[])=>void}) {
  const extra=rows.filter(r=>!declared.some(f=>f.name===r.name));
  return <div className="space-y-2">
    {declared.map(f=><ExpressionField key={f.name} label={`${f.label||f.name}${f.required?' *':''}`} value={rows.find(r=>r.name===f.name)?.value||''}
      change={value=>onChange([...rows.filter(r=>r.name!==f.name),...(value?[{name:f.name,value}]:[])])}/>)}
    {!declared.length&&<p className="opacity-70">It does not ask for any values.</p>}
    {extra.map(r=><p key={r.name} className="text-rose-500">It does not take “{r.name}”. <button type="button" className="underline" onClick={()=>onChange(rows.filter(x=>x!==r))}>Remove</button></p>)}
  </div>;
}

export function RunWorkflowConfig({n,patch,library,fields}:Props) {
  const rows=(n.inputs||[]) as Named[],hit=library.workflows.find(w=>w.id===n.workflowId);
  return <>
    <label>Sub-workflow<select className={select} value={n.workflowId||''} onChange={e=>{const next=library.workflows.find(w=>w.id===e.target.value);patch({workflowId:e.target.value,revision:next?.revision||0});}}>
      <option value="">Choose published workflow</option>
      {library.workflows.map(w=><option key={w.id} value={w.id}>{w.name} · v{w.revision}</option>)}
    </select></label>
    <p>Uses the pinned published version v{n.revision||'?'}. Child outputs are available as <code>{'{{output.name}}'}</code>. The error branch runs if the child stops or fails.</p>
    {hit&&!!n.revision&&hit.revision!==n.revision&&<p className="rounded-lg bg-amber-500/10 p-2.5">Version {hit.revision} is live now. <button type="button" className="font-semibold text-indigo-500" onClick={()=>patch({revision:hit.revision})}>Use v{hit.revision}</button></p>}
    <strong>Inputs (exposed as {'{{input.name}}'})</strong>
    {hit?.mode==='called'?<DeclaredValues rows={rows} declared={hit.accepts||[]} onChange={inputs=>patch({inputs})}/>
      :<RowsEditor rows={rows} onChange={inputs=>patch({inputs})} fields={fields} addLabel="input"/>}
  </>;
}
export function SendEventConfig({n,patch,library,fields}:Props) {
  const rows=(n.inputs||[]) as Named[],name=String(n.eventName||'');
  const listeners=library.workflows.filter(w=>w.mode==='custom'&&w.eventName===name);
  const wanted=listeners.flatMap(w=>w.accepts||[]).filter((f,i,all)=>all.findIndex(x=>x.name===f.name)===i);
  const missing=wanted.filter(f=>!rows.some(r=>r.name===f.name));
  return <>
    <p>Starts every live workflow whose trigger listens for this event. This workflow carries on without waiting for them.</p>
    <label>Event name<input className={input} list="custom-event-names" placeholder="order.paid" value={name} onChange={e=>patch({eventName:e.target.value.trim().toLowerCase()})}/></label>
    <datalist id="custom-event-names">{eventNames(library).map(k=><option key={k} value={k}/>)}</datalist>
    {!!name&&<p role="status" className="rounded-lg bg-[var(--bg-input)] p-2.5">{listeners.length?`Starts: ${listeners.map(w=>w.name).join(', ')}`:'No live workflow listens for this event yet.'}</p>}
    <strong>Values to send</strong>
    {!!missing.length&&<div className="flex flex-wrap gap-1">{missing.map(f=><button key={f.name} type="button" className="rounded bg-indigo-500/10 px-1.5 py-1 text-[10px]" onClick={()=>patch({inputs:[...rows,{name:f.name,value:''}]})}>+ {f.label||f.name}{f.required?' *':''}</button>)}</div>}
    <RowsEditor rows={rows} onChange={inputs=>patch({inputs})} fields={missing.length?undefined:fields} addLabel="value"/>
  </>;
}
