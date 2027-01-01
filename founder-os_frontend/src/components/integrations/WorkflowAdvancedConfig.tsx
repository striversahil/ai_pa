import { type Library,type Step } from '@/integrations/workflows';
import { Conditions,type Patch } from './WorkflowConditions';
import { inputClass as input,selectClass as select,textareaClass } from './gateway-ui';

const options=(items:string[])=>items.map(k=><option key={k} value={k}>{k}</option>);
const AI_OPS=['classify','extract','summarize','decide','draft'];

function RowsEditor({rows,onChange,fields,addLabel}:{rows:{name:string;value:string}[];onChange:(rows:{name:string;value:string}[])=>void;fields?:string[];addLabel:string}) {
  return <div className="space-y-2">
    {(rows||[]).map((row,i)=><div key={i} className="space-y-1 border-l-2 border-indigo-400 pl-2">
      <input aria-label="Name" className={input} placeholder="name" value={row.name} onChange={e=>onChange(rows.map((r,idx)=>idx===i?{...r,name:e.target.value}:r))}/>
      <input aria-label="Value" className={input} placeholder="Value or {{field}}" value={row.value} onChange={e=>onChange(rows.map((r,idx)=>idx===i?{...r,value:e.target.value}:r))}/>
      <button className="text-[10px] text-rose-500" onClick={()=>onChange(rows.filter((_,idx)=>idx!==i))}>Remove</button>
    </div>)}
    <button className="font-semibold text-indigo-500" onClick={()=>onChange([...rows,{name:'',value:''}])}>+ {addLabel}</button>
    {!!fields?.length&&<div className="flex flex-wrap gap-1">{fields.map(f=><button key={f} className="rounded bg-indigo-500/10 px-1.5 py-1 text-[10px]" onClick={()=>onChange([...rows,{name:f.replace(/\W/g,'_').slice(0,30),value:`{{${f}}}`}])}>+ {f}</button>)}</div>}
  </div>;
}

export function AdvancedConfig({n,patch,library,fields}:{n:Step;patch:Patch;library:Library;fields:string[]}) {
  const edit=(key:string,value:unknown)=>patch({[key]:value});
  if (n.kind==='wait_event') return <>
    <p>Rechecks on every cron tick. Branch <b>received</b> when matched, otherwise <b>timeout</b>.</p>
    <Conditions group={{rules:n.rules,join:n.join}} patch={patch} fields={fields} ops={library.ops}/>
    <div className="grid grid-cols-2 gap-2">
      <label>Timeout<input className={input} type="number" min={1} value={String(n.timeout??2)} onChange={e=>edit('timeout',Number(e.target.value))}/></label>
      <label>Unit<select className={select} value={n.timeoutUnit||'days'} onChange={e=>edit('timeoutUnit',e.target.value)}>{options(['minutes','hours','days'])}</select></label>
    </div>
  </>;
  if (n.kind==='search') return <>
    <label>CRM source<select className={select} value={n.source||'customer'} onChange={e=>patch({source:e.target.value,rules:[]})}>{options(Object.keys(library.fields))}</select></label>
    <p>Finds matching records and exposes them as <code>records</code> for a For each node. Limit 1–50.</p>
    <Conditions group={{rules:n.rules,join:n.join}} patch={patch} fields={library.fields[n.source||'customer']||[]} ops={library.ops}/>
    <label>Limit<input className={input} type="number" min={1} max={50} value={String(n.limit??20)} onChange={e=>edit('limit',Number(e.target.value))}/></label>
  </>;
  if (n.kind==='foreach') return <>
    <label>Array field<select className={select} value={n.items||'records'} onChange={e=>edit('items',e.target.value)}>{options(['records',...fields])}</select></label>
    <label>Batch size<input className={input} type="number" min={1} max={50} value={String(n.batchSize??1)} onChange={e=>edit('batchSize',Number(e.target.value))}/></label>
    <p>Each iteration exposes <code>{'{{item}}'}</code>, <code>{'{{item.field}}'}</code> and <code>{'{{index}}'}</code>. Connect <b>next</b> to the repeated body and <b>done</b> after the loop.</p>
  </>;
  if (n.kind==='update') {
    const target=n.target||'customer';
    const allowed=library.updates[target]||[];
    return <>
      <label>Target<select className={select} value={target} onChange={e=>patch({target:e.target.value,fields:{}})}>{options(Object.keys(library.updates))}</select></label>
      <p>Only blank fields are filled; existing values are never overwritten. Status, money and other fields are not allowed.</p>
      {allowed.map(field=><label key={field} className="block space-y-1">{field}
        <input className={input} placeholder="Value or {{field}}" value={n.fields?.[field]||''} onChange={e=>{const next={...(n.fields||{})};if(e.target.value)next[field]=e.target.value;else delete next[field];edit('fields',next);}}/>
      </label>)}
      <div className="flex flex-wrap gap-1">{fields.map(f=><button key={f} className="rounded bg-indigo-500/10 px-1.5 py-1 text-[10px]" onClick={()=>edit('fields',{...(n.fields||{}),[allowed[0]]:`{{${f}}}`})}>+ {f}</button>)}</div>
    </>;
  }
  if (n.kind==='run_workflow') return <>
    <label>Sub-workflow<select className={select} value={n.workflowId||''} onChange={e=>{const hit=library.workflows.find(w=>w.id===e.target.value);patch({workflowId:e.target.value,revision:hit?.revision||0});}}>
      <option value="">Choose published workflow</option>
      {library.workflows.map(w=><option key={w.id} value={w.id}>{w.name} · v{w.revision}</option>)}
    </select></label>
    <p>Uses the pinned published version v{n.revision||'?'}. Child outputs are available as <code>{'{{output.name}}'}</code>. The error branch runs if the child stops or fails.</p>
    <strong>Inputs (exposed as {'{{input.name}}'})</strong>
    <RowsEditor rows={n.inputs||[]} onChange={rows=>edit('inputs',rows)} fields={fields} addLabel="input"/>
  </>;
  if (n.kind==='set_output') return <>
    <p>Values become available to the parent workflow as <code>{'{{output.name}}'}</code>.</p>
    <RowsEditor rows={n.outputs||[]} onChange={rows=>edit('outputs',rows)} fields={fields} addLabel="output"/>
  </>;
  if (n.kind==='ai') return <>
    <label>Operation<select className={select} value={n.operation||'classify'} onChange={e=>edit('operation',e.target.value)}>{options(AI_OPS)}</select></label>
    <label>Prompt<textarea className={textareaClass} rows={5} placeholder="Classify this customer reply..." value={n.prompt||''} onChange={e=>edit('prompt',e.target.value)}/></label>
    <div className="flex flex-wrap gap-1">{fields.map(f=><button key={f} className="rounded bg-indigo-500/10 px-1.5 py-1 text-[10px]" onClick={()=>edit('prompt',(n.prompt||'')+`{{${f}}}`)}>{f}</button>)}</div>
    {['classify','decide'].includes(n.operation||'')&&<label>Allowed labels (comma separated)<input className={input} placeholder="interested, not interested" value={n.labels||''} onChange={e=>edit('labels',e.target.value)}/></label>}
    {n.operation==='extract'&&<label>Output fields (comma separated)<input className={input} placeholder="company, product, quantity" value={n.outputFields||''} onChange={e=>edit('outputFields',e.target.value)}/></label>}
    <p>Results are available as <code>{`{{ai.${n.id}.label}}`}</code>, <code>{`{{ai.${n.id}.text}}`}</code> or <code>{`{{ai.${n.id}.field}}`}</code>. Invalid output goes to <b>error</b>. Sandbox mock: <code>ai.{n.id}</code>.</p>
  </>;
  if (n.kind==='approval') return <label>Approval message<textarea className={textareaClass} rows={4} value={n.body||''} onChange={e=>edit('body',e.target.value)}/></label>;
  if (n.kind==='note') return <label>Note<textarea className={textareaClass} rows={4} value={n.body||''} onChange={e=>edit('body',e.target.value)}/></label>;
  return null;
}
