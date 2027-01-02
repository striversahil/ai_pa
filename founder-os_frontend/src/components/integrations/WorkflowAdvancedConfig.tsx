import { type Library,type Rule,type Step } from '@/integrations/workflows';
import { Conditions,type Patch } from './WorkflowConditions';
import { ExpressionField } from './WorkflowMapping';
import { inputClass as input,selectClass as select,textareaClass } from './gateway-ui';

const options=(items:string[])=>items.map(k=><option key={k} value={k}>{k}</option>);
const AI_OPS=['classify','extract','summarize','decide','draft'];

type Named={name:string;value:string;type?:string};
function RowsEditor({rows,onChange,fields,addLabel}:{rows:Named[];onChange:(rows:Named[])=>void;fields?:string[];addLabel:string}) {
  return <div className="space-y-2">
    {(rows||[]).map((row,i)=><div key={i} className="space-y-1 border-l-2 border-indigo-400 pl-2">
      <input aria-label="Name" className={input} placeholder="name" value={row.name} onChange={e=>onChange(rows.map((r,idx)=>idx===i?{...r,name:e.target.value}:r))}/>
      <ExpressionField label="Value" value={row.value} change={value=>onChange(rows.map((r,idx)=>idx===i?{...r,value}:r))}/>
      {addLabel==='output'&&<select aria-label="Output type" className={select} value={row.type||'text'} onChange={e=>onChange(rows.map((r,idx)=>idx===i?{...r,type:e.target.value}:r))}>{options(['text','numeric','boolean','json'])}</select>}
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
    <label>Order<select className={select} value={String(n.sort||'newest')} onChange={e=>edit('sort',e.target.value)}>{options(['newest','oldest'])}</select></label>
  </>;
  if (n.kind==='foreach') {
    const skipRules=(n.skipRules as Rule[]|undefined)||[];
    return <>
      <div className="grid grid-cols-2 gap-2">
        <label>Batch size<input className={input} type="number" min={1} max={50} value={String(n.batchSize??1)} onChange={e=>edit('batchSize',Number(e.target.value))}/></label>
        <label>Item limit · 0 = all<input className={input} type="number" min={1} max={1000} value={String(Number(n.maxItems||0))} onChange={e=>edit('maxItems',Math.max(0,Number(e.target.value)))}/></label>
      </div>
      <label>When an item fails<select className={select} value={String(n.errorPolicy||'stop')} onChange={e=>edit('errorPolicy',e.target.value)}>{options(['stop','continue'])}</select></label>
      <p>Each iteration exposes <code>{'{{item}}'}</code>, <code>{'{{item.field}}'}</code> and <code>{'{{index}}'}</code>. <b>stop</b> pauses the run for review; <b>continue</b> records the failure and moves to the next item. Connect <b>next</b> to the repeated body and <b>done</b> after the loop. Use Collect in the inspector to save per-item results.</p>
      <details><summary>Skip items matching conditions</summary>
        <Conditions group={{rules:skipRules,join:(n.skipJoin as string)||'all'}} patch={p=>patch(p.join!==undefined?{skipJoin:p.join}:{skipRules:p.rules})}
          fields={[...fields,...fields.map(f=>'item.'+f),'item.id']} ops={library.ops}/>
      </details>
    </>;
  }
  if (n.kind==='update') {
    const target=n.target||'customer';
    const allowed=library.updates[target]||[];
    return <>
      <label>Target<select className={select} value={target} onChange={e=>patch({target:e.target.value,fields:{}})}>{options(Object.keys(library.updates))}</select></label>
      <p>Only blank fields are filled; existing values are never overwritten. Status, money and other fields are not allowed.</p>
      {allowed.map(field=><ExpressionField key={field} label={field} value={n.fields?.[field]||''} change={value=>{
        const next={...(n.fields||{})};if(value)next[field]=value;else delete next[field];edit('fields',next);
      }}/>)}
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
    <ExpressionField label="Prompt" multiline value={n.prompt||''} change={prompt=>patch({prompt})}/>
    {['classify','decide'].includes(n.operation||'')&&<label>Allowed labels (comma separated)<input className={input} placeholder="interested, not interested" value={n.labels||''} onChange={e=>edit('labels',e.target.value)}/></label>}
    {n.operation==='extract'&&<label>Output fields (comma separated)<input className={input} placeholder="company, product, quantity" value={n.outputFields||''} onChange={e=>edit('outputFields',e.target.value)}/></label>}
    <p>Results are available as <code>{`{{ai.${n.id}.label}}`}</code>, <code>{`{{ai.${n.id}.text}}`}</code> or <code>{`{{ai.${n.id}.field}}`}</code>. Invalid output goes to <b>error</b>. Sandbox mock: <code>ai.{n.id}</code>.</p>
  </>;
  if (n.kind==='approval') return <ExpressionField label="Approval message" multiline value={n.body||''} change={body=>patch({body})}/>;
  if (n.kind==='note') return <label>Note<textarea className={textareaClass} rows={4} value={n.body||''} onChange={e=>edit('body',e.target.value)}/></label>;
  return null;
}
