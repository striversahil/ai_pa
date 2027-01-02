"use client";
import dynamic from 'next/dynamic';
import {useState} from 'react';
import {Workflow,Plus} from 'lucide-react';
import { Button,Pager,Badge } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import { useLiveQuery } from '@/hooks/useLiveData';
import {getLibrary,path,getDraft,starters,crmGraph,command,type Draft,type Trace,type ListRow} from '@/integrations/workflows';
import { inputClass,selectClass } from './gateway-ui';
import { WorkflowAccess } from './WorkflowAccess';
import { fmtIstDateTime as ist } from '@/lib/format';
import { Messaging } from './Messaging';

const Builder=dynamic(()=>import('./WorkflowBuilder').then(m=>m.WorkflowBuilder),{ssr:false});
export function Workflows({kind='flows',account='',accounts=[],group='',embedded=false}:{kind?:string;account?:string;accounts?:string[];group?:string;embedded?:boolean}) {
  const flows=kind==='flows';
  const [filters,filter]=useState<Record<string,string>>({}),[access,organize]=useState<ListRow>();
  const q=usePagedQuery<ListRow>(path,{events:['integrations'],filters:{kind,group,...filters}});
  const lib=useLiveQuery(getLibrary,{events:[],deps:[]});
  const [draft,open]=useState<Draft|null>(null),[error,warn]=useState(''),[busy,lock]=useState(false);
  const [proof,setProof]=useState(''),[ref,setRef]=useState('');
  const [legacy,setLegacy]=useState(false);
  async function act(fn:()=>Promise<unknown>) {
    warn('');lock(true);try{await fn();q.refresh();}catch(e){warn(e instanceof Error?e.message:'Workflow unavailable');}finally{lock(false);}
  }
  const library=lib.data;
  const root=library?.root;
  if(library?.empty) return <p>No workflows have been shared with your roles yet.</p>;
  const states=flows?['draft','live','paused']:['waiting','held','approval','paused','running','complete','stopped','uncertain'];
  const set=(key:string,value:string)=>filter({...filters,[key]:value});
  return <div className="space-y-3 text-xs text-[var(--text-primary)]">
    <header className="flex flex-wrap items-center gap-2">
      <Workflow className="text-indigo-500"/><h2 className="mr-auto text-base font-bold">{flows?group==='sla'?'SLA workflows':'My workflows':kind==='scheduled'?'Upcoming workflow steps':'Execution history'} · {q.total}</h2>
      {library?.sandbox&&<Badge tone="warning">Sandbox · simulation only</Badge>}
      <input className={`${inputClass} max-w-52`} placeholder={flows?'Search workflows':'Search record, state or flow'} value={q.q} onChange={e=>q.setQ(e.target.value)}/>
      <Button size="sm" variant="secondary" onClick={q.refresh}>Refresh{q.changes?` (${q.changes})`:''}</Button>
      {flows&&root&&<Button size="sm" icon={<Plus size={14}/>} onClick={()=>open({graph:group==='sla'?starters('').at(-1)!:starters('')[0]})}>New workflow</Button>}
    </header>
    <div className="flex flex-wrap gap-2">
      <select aria-label="Status" className={`${selectClass} max-w-40`} value={filters.state||''} onChange={e=>set('state',e.target.value)}><option value="">All statuses</option>{states.map(s=><option key={s}>{s}</option>)}</select>
      {root&&<select aria-label="Owner" className={`${selectClass} max-w-48`} value={filters.owner||''} onChange={e=>set('owner',e.target.value)}><option value="">All owners</option>{library.owners?.map(u=><option key={u.id} value={u.id}>{u.name||u.email}</option>)}</select>}
      {['folder','label'].map(k=><input key={k} aria-label={`Filter ${k}`} className={`${inputClass} max-w-40`} placeholder={`Exact ${k}`} value={filters[k]||''} onChange={e=>set(k,e.target.value)}/>)}
      <button onClick={()=>{filter({});q.setQ('');}}>Clear filters</button>
    </div>
    {flows&&root&&<div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-4">
      <strong>Start from a recipe</strong><p className="mb-3 mt-1 opacity-70">Choose any example, then adjust the trigger, filters, timing and messages on the canvas.</p>
      <div className="flex flex-wrap gap-2">{starters('').slice(1).filter(crmGraph).filter(g=>!group||g.nodes.some(n=>n.kind==='sla')===(group==='sla')).map(graph=><button key={graph.name} className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2 font-semibold hover:border-indigo-500" onClick={()=>open({graph})}>{graph.name}</button>)}
        <label className="cursor-pointer p-2 text-indigo-500">Import JSON<input type="file" accept=".json" hidden onChange={e=>{const file=e.target.files?.[0];if(file)void act(async()=>{
          if(file.size>75000)throw Error('File too large');
          const graph=JSON.parse(await file.text());
          const saved=await command('save',{graph});open({...saved,graph});
        });}}/></label>
      </div></div>}
    {!!(error||q.error||lib.error)&&<p className="text-rose-500" role="alert">{String(error||q.error||lib.error)}</p>}
    {q.loading&&!q.rows.length?<p>Loading…</p>:!q.rows.length&&<p className="p-6 text-center opacity-60">{flows?'No saved workflows yet.':'No executions here yet.'}</p>}
    {q.rows.map(row=>{
      const publish=row.rights.includes('publish'),run=row.rights.includes('run');
      const button=(action:string,title:string,extra={})=><Button size="sm" variant="secondary" disabled={busy} onClick={()=>void act(()=>command(action,{id:row.id,revision:row.revision,...extra}))}>{title}</Button>;
      return <div key={row.id} className="rounded-xl border border-[var(--border-card)] p-3">
        <div className="flex flex-wrap items-center gap-2"><div className="mr-auto"><strong>{row.name}</strong><p className="mt-1 opacity-70">{flows?`Draft v${row.revision} · ${row.completed}/${row.runs} completed`:`${row.ref} · v${row.revision} · ${ist(row.state==='waiting'?row.due:row.stamp)} IST`}</p></div>
          {flows?<>
            {row.enabled&&row.slot&&<span>Next scan · {ist(row.slot)} IST</span>}
            <Badge tone={row.enabled?'success':'neutral'}>{row.enabled?`Live v${row.live}`:row.live?'Paused':'Draft'}</Badge>
            {!!row.live&&publish&&!library?.sandbox&&(row.enabled?button('pause','Pause'):button('resume','Resume'))}
            {root&&<Button size="sm" variant="secondary" onClick={()=>organize(row)}>Organize</Button>}
            <Button size="sm" disabled={busy||!library} onClick={()=>void act(async()=>open({...await getDraft(row.id),rights:row.rights}))}>{row.rights.includes('edit')?'Edit':'View'}</Button>
          </>:<>
            <Badge tone={row.state==='complete'?'success':'neutral'}>{row.state}</Badge>
            {run&&row.state==='waiting'&&button('suspend','Pause')}
            {root&&row.state==='approval'&&button('approve','Approve')}
            {run&&['paused','held'].includes(row.state)&&button('retry',row.state==='paused'?'Resume':'Retry step')}
            {run&&['waiting','approval','paused','held'].includes(row.state)&&button('cancel','Cancel')}
          </>}
        </div>
        {(row.reason||row.error)&&<p className="my-2 text-amber-600">{row.reason||row.error}</p>}
        <div className="mt-2 flex flex-wrap gap-2 opacity-75">{row.ownerName||'Root'}{row.folder&&<button onClick={()=>set('folder',row.folder)}> / {row.folder}</button>}{row.labels.map(l=><button key={l} className="rounded bg-indigo-500/10 px-2" onClick={()=>set('label',l)}>#{l}</button>)}</div>
        {root&&row.reason?.startsWith('Consent required')&&<div className="flex gap-2"><input className={inputClass} placeholder="Opt-in date and source" value={proof} onChange={e=>setProof(e.target.value)}/>{proof.trim().length>=8&&button('consent','Record consent',{evidence:proof})}</div>}
        {flows&&run&&!library?.sandbox&&!!row.enabled&&row.manual===1&&<div className="flex gap-2"><input className={inputClass} placeholder="CRM record ID" value={ref} onChange={e=>setRef(e.target.value)}/>{button('manual',`Run live v${row.live}`,{ref})}</div>}
        {!flows&&<details className="mt-2"><summary className="cursor-pointer">Step trace · {row.node} · {row.id}</summary>{JSON.parse(row.trace).map((s:Trace,i:number)=><details className="mt-2 rounded-lg bg-[var(--bg-input)] p-2" key={i}>
          <summary className="cursor-pointer break-words">{i+1}. {ist(s.at)} · {s.kind} {s.iteration&&`[${s.iteration}]`} · {s.outcome||s.port} → {s.result}</summary>
          <pre className="whitespace-pre-wrap break-all">{s.id} → {s.port}{'\n'}Input snapshot: {s.input||'—'}{'\n'}Output snapshot: {s.output||'—'}</pre>
        </details>)}</details>}
      </div>;
    })}
    {!!q.total&&<Pager page={q.page} limit={q.limit} total={q.total} totalPages={q.totalPages} onPage={q.setPage} noun={flows?'workflows':'runs'}/>}
    {access&&library&&<WorkflowAccess row={access} library={library} close={()=>{organize(undefined);q.refresh();}}/>}
    {flows&&<>{root&&embedded&&<div className="flex justify-between"><button onClick={()=>setLegacy(!legacy)}>Existing messaging rules {legacy?'−':'+'}</button>
      <button className="text-rose-500" onClick={()=>{if(window.confirm('Pause all visual workflows?'))void act(()=>command('pauseAll'));}}>Pause all workflows</button></div>}
      {legacy&&<Messaging account={account} templates={false}/>}
      {draft&&library&&<Builder initial={draft} library={library} accounts={accounts} close={()=>{open(null);q.refresh();}}/>}</>}
  </div>;
}
