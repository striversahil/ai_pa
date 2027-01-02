"use client";
import { createContext,useContext,useRef,useState,type ReactNode } from 'react';
import { Braces,Database } from 'lucide-react';
import { Pager,TabBar } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import { labels,path,type Graph } from '@/integrations/workflows';
import { testStep,useWorkflowPreview,type NodeTest,type Preview,type RecordChoice } from '@/integrations/useWorkflowPreview';
import { inputClass,textareaClass } from './gateway-ui';
import { VisualFieldContext } from './WorkflowVisualContext';
import { VisualExpressionField } from './WorkflowVariableField';

type Binding={fields:{path:string;label:string;value:string}[];preview?:Preview;error?:string};
const Mapping=createContext<Binding>({fields:[]});

function Records({source,choose}:{source:string;choose:(row:RecordChoice)=>void}) {
  const query=usePagedQuery<{id:string;label:string}>(path,{events:[],filters:{kind:'records',source}});
  return <div className="space-y-2">
    <input aria-label="Find CRM record" className={inputClass} placeholder="Search name, number or ID" value={query.q} onChange={e=>query.setQ(e.target.value)}/>
    <div className="max-h-44 overflow-auto">
      {query.error?<p role="alert">{String(query.error)}</p>:query.loading?'Loading…':!query.total?'No matching records':query.rows.map(row=>
        <button key={row.id} className="block w-full truncate rounded p-1.5 text-left hover:bg-indigo-500/10" title={row.id}
          onClick={()=>choose({...row,source})}>{row.label||row.id}</button>)}
    </div>
    {query.totalPages>1&&<Pager page={query.page} limit={query.limit} total={query.total} totalPages={query.totalPages} onPage={query.setPage} noun="records"/>}
  </div>;
}

export function WorkflowMapping({graph,node,source,json,record,choose,children,keys,id,allowRecords=true,onPin}:{
  id?:string;allowRecords?:boolean;onPin?:(node:string,output:unknown)=>void;
  graph:Graph;node:string;source:string;json:string;record?:RecordChoice;choose:(r?:RecordChoice)=>void;children:ReactNode;keys:string[];
}) {
  const [open,toggle]=useState(false);
  const {preview,error}=useWorkflowPreview(graph,node,json,record,id);
  const [busy,setBusy]=useState(false),[query,search]=useState(''),[inputView,setInputView]=useState<'schema'|'table'|'json'>('schema');
  const [test,setTest]=useState<{graph:Graph;json:string;record?:RecordChoice;result?:NodeTest;error?:string}>();
  const current=test?.graph===graph&&test.json===json&&test.record===record?test:undefined;
  async function runStep() {
    setBusy(true);setTest(undefined);
    try {setTest({graph,json,record,result:await testStep(graph,node,json,record,id)});}
    catch(e) {setTest({graph,json,record,error:e instanceof Error?e.message:String(e)});}
    finally {setBusy(false);}
  }
  const names=new Map(graph.nodes.map(n=>[n.id,n.label||labels[n.kind]]));
  const trigger=graph.nodes.find(n=>n.kind==='trigger')?.id;
  const rank=(key:string)=>key.startsWith(`nodes.${trigger}.`)?1:key.startsWith('nodes.')?0:2;
  const options=new Map<string,string>();
  for(const f of preview?.fields||[]) options.set(f.path,f.value);
  for(const key of keys) if(!options.has(key)) options.set(key,'');
  const q=query.trim().toLowerCase();
  const fields=[...options].map(([path,value])=>{
    const label=path.replace(/^nodes\.([\w-]+)\./,(_,id)=>`${names.get(id)||id} › `);
    return {path,label,value};
  }).sort((a,b)=>rank(a.path)-rank(b.path)).filter(f=>!q||`${f.label} ${f.value} ${f.path}`.toLowerCase().includes(q));
  const pretty=current?.result?JSON.stringify(current.result.output,null,2):'';
  let pinned=false;try {pinned=!!JSON.parse(json)?.pinned?.[node];}catch{/* invalid test JSON */}
  return <Mapping.Provider value={{fields,preview,error}}>
    <div className="space-y-2 rounded-xl border border-[var(--border-card)] p-2.5">
      <div className="flex flex-wrap items-center gap-2 font-semibold"><Database size={14}/> Preview data
        {pinned&&<span className="rounded bg-violet-500/15 px-2 py-0.5 text-[10px] text-violet-500">Pinned data applied</span>}
        <button className="ml-auto rounded-lg bg-indigo-500/10 px-3 py-1 text-indigo-500" disabled={busy} onClick={()=>void runStep()}>{busy?'Testing…':'Test step'}</button>
        {allowRecords&&<button className="text-indigo-500" onClick={()=>toggle(!open)}>{open?'Close':'Choose CRM record'}</button>}
      </div>
      <p className="break-words">{record?`${source} · ${record.label||record.id}`:allowRecords?'Using test JSON. Choose a CRM record to preview real lookups.':'Test JSON · edit in Test workflow'}</p>
      {record&&<button className="text-indigo-500" onClick={()=>choose()}>Use test JSON</button>}
      {open&&<Records key={source} source={source} choose={r=>{choose(r);toggle(false);}}/>}
      {error&&<p role="alert" className="break-words text-rose-500">{error}</p>}
    </div>
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
      <section className="min-w-0 space-y-2 rounded-xl border border-[var(--border-card)] p-2">
        <div className="flex items-center justify-between gap-1"><strong>Input</strong>
          <div className="flex gap-1">{(['schema','table','json'] as const).map(v=><button key={v} aria-pressed={inputView===v} className={`rounded px-1.5 py-0.5 capitalize ${inputView===v?'bg-indigo-500/15 text-indigo-500':''}`} onClick={()=>setInputView(v)}>{v}</button>)}</div>
        </div>
        <input aria-label="Search input fields" className={inputClass} placeholder="Search input" value={query} onChange={e=>search(e.target.value)}/>
        {inputView==='json'?<pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2">{JSON.stringify(fields.reduce<Record<string,string>>((a,f)=>{a[f.path]=f.value;return a;},{}),null,2)}</pre>:
          inputView==='table'?<div className="max-h-72 overflow-auto"><table className="w-full text-left text-[10px]"><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody>{fields.filter(f=>f.value).map(f=><tr key={f.path} className="border-t border-[var(--border-card)]"><td className="py-1 pr-1 align-top break-all">{f.label}</td><td className="py-1 break-all text-teal-600">{f.value}</td></tr>)}</tbody></table></div>:
          <div className="max-h-72 space-y-1 overflow-auto break-all">{fields.filter(f=>f.value).map(f=><div className="flex justify-between gap-1 rounded-lg bg-[var(--bg-input)] p-1.5" key={f.path}><span className="break-all">{f.label}</span><span className="max-w-[45%] truncate text-teal-600" title={f.value}>{f.value}</span></div>)}{!fields.some(f=>f.value)&&<p className="opacity-60">No input values yet.</p>}</div>}
      </section>
      <section className="min-w-0 space-y-2 rounded-xl border border-[var(--border-card)] p-2">
        <div className="flex items-center justify-between"><strong>Parameters</strong>{onPin&&current?.result&&<button className="text-[10px] text-violet-500" onClick={()=>onPin(node,current.result!.output)}>Pin output</button>}</div>
        <div className="space-y-2">{children}</div>
      </section>
      <section className="min-w-0 space-y-2 rounded-xl border border-[var(--border-card)] p-2">
        <div className="flex items-center justify-between"><strong>Output</strong>{pretty&&<button className="text-[10px] text-indigo-500" onClick={()=>void navigator.clipboard?.writeText(pretty)}>Copy JSON</button>}</div>
        {current?.error?<p role="alert" className="break-words text-rose-500">{current.error}</p>:current?.result?<>
          <b className={current.result.step.port==='error'?'text-rose-500':''}>{current.result.step.result}</b>
          <p className="text-[10px] opacity-60">Execution · success · duration {current.result.step.duration != null ? `${current.result.step.duration}ms` : '—'} · branch {current.result.step.port}</p>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2">{pretty}</pre>
          <details><summary>Resolved input</summary><pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(current.result.input,null,2)}</pre></details>
        </>:<p className="opacity-60">Test this step to inspect its actual action result, receipts and duration.</p>}
      </section>
    </div>
  </Mapping.Provider>;
}

export function ExpressionField(props:{label:string;value:string;change:(value:string)=>void;multiline?:boolean}) {
  const visual=useContext(VisualFieldContext);
  if(visual) return <VisualExpressionField {...props}/>;
  return <LegacyExpressionField {...props}/>;
}

function LegacyExpressionField({label,value,change,multiline=false}:{
  label:string;value:string;change:(value:string)=>void;multiline?:boolean;
}) {
  const {preview,fields,error}=useContext(Mapping);
  const [open,toggle]=useState(false),[query,search]=useState('');
  const field=useRef<HTMLInputElement|HTMLTextAreaElement|null>(null);
  const result=preview?.rendered.find(r=>r.text===value);
  function insert(path:string) {
    const el=field.current;
    if(!el) return;
    const token=`{{${path}}}`,start=el.selectionStart??value.length,end=el.selectionEnd??start;
    change(value.slice(0,start)+token+value.slice(end));
    toggle(false);search('');
    requestAnimationFrame(()=>{el.focus();el.setSelectionRange(start+token.length,start+token.length);});
  }
  const props={
    ref:(el:HTMLInputElement|HTMLTextAreaElement|null)=>{field.current=el;},
    'aria-label':label,value,placeholder:'Value or {{field}}',
    onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>change(e.target.value),
    onDragOver:(e:React.DragEvent)=>{if(e.dataTransfer.types.includes('application/workflow-field')) e.preventDefault();},
    onDrop:(e:React.DragEvent)=>{
      const path=e.dataTransfer.getData('application/workflow-field');
      if(path){e.preventDefault();insert(path);}
    },
  };
  const filtered=fields.filter(f=>`${f.label} ${f.value} ${f.path}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="space-y-1.5">
    <div className="flex items-center justify-between gap-2"><span>{label}</span>
      <button className="inline-flex items-center gap-1 text-indigo-500" aria-expanded={open} onClick={()=>toggle(!open)}>
        <Braces size={13}/>{open?'Close fields':'Map field'}
      </button>
    </div>
    {multiline?<textarea {...props} rows={4} className={textareaClass}/>:<input {...props} className={inputClass}/>}
    {value.includes('{{')&&!error&&<div aria-live="polite" className={`whitespace-pre-wrap break-words rounded-lg p-2 ${result?.error?'bg-rose-500/10 text-rose-500':'bg-teal-500/10'}`}>
      {result?.error||(!result?'Resolving…':`Preview · ${result.value}`)}
    </div>}
    {open&&<div className="space-y-1 rounded-lg border border-[var(--border-card)] p-2">
      <input className={inputClass} aria-label="Filter mapping fields" placeholder="Search fields or values" value={query} onChange={e=>search(e.target.value)}/>
      <div className="max-h-48 overflow-auto">
        {filtered.map(f=><button key={f.path} title={`{{${f.path}}}`} draggable onDragStart={e=>e.dataTransfer.setData('application/workflow-field',f.path)}
          onClick={()=>insert(f.path)} className="flex w-full justify-between gap-1 rounded p-1.5 text-left hover:bg-indigo-500/10">
          <span className="break-all">{f.label}</span><span className="max-w-[46%] truncate text-teal-600">{f.value}</span>
        </button>)}
        {!filtered.length&&<p>No matching fields</p>}
      </div>
      <p className="text-[10px] opacity-70">Click or drag to insert. Try {'{{client | upper}}'} or {'{{total | number}}'}.</p>
    </div>}
  </div>;
}
