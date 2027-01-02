"use client";
import { createContext,useContext,useRef,useState,type ReactNode } from 'react';
import { Braces,Database } from 'lucide-react';
import { Pager,TabBar } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import { labels,path,type Graph } from '@/integrations/workflows';
import { testStep,useWorkflowPreview,type NodeTest,type Preview,type RecordChoice } from '@/integrations/useWorkflowPreview';
import { inputClass,textareaClass } from './gateway-ui';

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

export function WorkflowMapping({graph,node,source,json,record,choose,children,keys,id,allowRecords=true}:{
  id?:string;allowRecords?:boolean;
  graph:Graph;node:string;source:string;json:string;record?:RecordChoice;choose:(r?:RecordChoice)=>void;children:ReactNode;keys:string[];
}) {
  const [open,toggle]=useState(false);
  const {preview,error}=useWorkflowPreview(graph,node,json,record,id);
  const [tab,setTab]=useState('settings'),[busy,setBusy]=useState(false);
  const [test,setTest]=useState<{graph:Graph;json:string;record?:RecordChoice;result?:NodeTest;error?:string}>();
  const current=test?.graph===graph&&test.json===json&&test.record===record?test:undefined;
  async function runStep() {
    setBusy(true);setTab('output');setTest(undefined);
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
  const fields=[...options].map(([path,value])=>{
    const label=path.replace(/^nodes\.([\w-]+)\./,(_,id)=>`${names.get(id)||id} › `);
    return {path,label,value};
  }).sort((a,b)=>rank(a.path)-rank(b.path));
  return <Mapping.Provider value={{fields,preview,error}}>
    <div className="space-y-2 rounded-xl border border-[var(--border-card)] p-2.5">
      <div className="flex items-center gap-2 font-semibold"><Database size={14}/> Preview data
        {allowRecords&&<button className="ml-auto text-indigo-500" onClick={()=>toggle(!open)}>{open?'Close':'Choose CRM record'}</button>}
      </div>
      <p className="break-words">{record?`${source} · ${record.label||record.id}`:allowRecords?'Using test JSON. Choose a CRM record to preview real lookups.':'Test JSON · edit in Test workflow'}</p>
      {record&&<button className="text-indigo-500" onClick={()=>choose()}>Use test JSON</button>}
      {open&&<Records key={source} source={source} choose={r=>{choose(r);toggle(false);}}/>}
      {error&&<p role="alert" className="break-words text-rose-500">{error}</p>}
    </div>
    <TabBar items={[{key:'input',label:'Input'},{key:'settings',label:'Settings'},{key:'output',label:'Output'}]} active={tab} onChange={setTab} ariaLabel="Node inspector"/>
    <button className="w-full rounded-lg bg-indigo-500/10 p-2 font-semibold text-indigo-500" disabled={busy} onClick={()=>void runStep()}>{busy?'Testing…':'Test step'}</button>
    {tab==='settings'?children:tab==='input'?<div className="space-y-1 break-all">
      {fields.filter(f=>f.value).map(f=><div className="rounded-lg bg-[var(--bg-input)] p-2" key={f.path}><b>{f.label}</b><p>{f.value}</p></div>)}
    </div>:<div className="space-y-2 break-words">
      {current?.error?<p role="alert" className="text-rose-500">{current.error}</p>:current?.result?<>
        <b className={current.result.step.port==='error'?'text-rose-500':''}>{current.result.step.result}</b>
        <pre className="whitespace-pre-wrap break-all rounded-lg bg-[var(--bg-input)] p-2">{JSON.stringify(current.result.output,null,2)}</pre>
        <details><summary>Full input</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(current.result.input,null,2)}</pre></details>
      </>:<p>Test this step with its upstream inputs. No writes or sends.</p>}
    </div>}
  </Mapping.Provider>;
}

export function ExpressionField({label,value,change,multiline=false}:{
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
