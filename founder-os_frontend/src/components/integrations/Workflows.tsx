"use client";
import dynamic from 'next/dynamic';
import {useState} from 'react';
import {Workflow,Plus} from 'lucide-react';
import { Button,Pager,Badge } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import { useLiveQuery } from '@/hooks/useLiveData';
import {getLibrary,path,getDraft,starters,crmGraph,command,type Draft,type Trace,type ListRow} from '@/integrations/workflows';
import { inputClass } from './gateway-ui';
import { Messaging } from './Messaging';

const Builder=dynamic(()=>import('./WorkflowBuilder').then(m=>m.WorkflowBuilder),{ssr:false});
const ist=(s:string)=>new Date(s).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});
export function Workflows({kind='flows',account='',accounts=[]}:{kind?:string;account?:string;accounts?:string[]}) {
  const flows=kind==='flows';
  const q=usePagedQuery<ListRow>(path,{events:['integrations'],filters:{kind}});
  const lib=useLiveQuery(getLibrary,{events:[],deps:[]});
  const [draft,open]=useState<Draft|null>(null),[error,warn]=useState(''),[busy,lock]=useState(false);
  const [proof,setProof]=useState(''),[ref,setRef]=useState('');
  const [legacy,setLegacy]=useState(false);
  async function act(fn:()=>Promise<unknown>) {
    warn('');lock(true);try{await fn();q.refresh();}catch(e){warn(e instanceof Error?e.message:'Workflow unavailable');}finally{lock(false);}
  }
  const library=lib.data;
  return <div className="space-y-3 text-xs text-[var(--text-primary)]">
    <header className="flex flex-wrap items-center gap-2">
      <Workflow className="text-indigo-500"/><h2 className="mr-auto text-base font-bold">{flows?'My workflows':kind==='scheduled'?'Upcoming workflow steps':'Execution history'} · {q.total}</h2>
      {library?.sandbox&&<Badge tone="warning">Sandbox · simulation only</Badge>}
      <input className={`${inputClass} max-w-52`} placeholder={flows?'Search workflows':'Search record, state or flow'} value={q.q} onChange={e=>q.setQ(e.target.value)}/>
      <Button size="sm" variant="secondary" onClick={q.refresh}>Refresh{q.changes?` (${q.changes})`:''}</Button>
      {flows&&<Button size="sm" icon={<Plus size={14}/>} disabled={!library} onClick={()=>open({graph:starters('')[0]})}>New workflow</Button>}
    </header>
    {flows&&library&&<div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-4">
      <strong>Start from a recipe</strong><p className="mb-3 mt-1 opacity-70">Choose any example, then adjust the trigger, filters, timing and messages on the canvas.</p>
      <div className="flex flex-wrap gap-2">{starters('').slice(1).filter(crmGraph).map(graph=><button key={graph.name} className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2 font-semibold hover:border-indigo-500" onClick={()=>open({graph})}>{graph.name}</button>)}
        <label className="cursor-pointer p-2 text-indigo-500">Import JSON<input type="file" accept=".json" hidden onChange={e=>{const file=e.target.files?.[0];if(file)void act(async()=>{
          if(file.size>75000)throw Error('File too large');
          const graph=JSON.parse(await file.text());
          const saved=await command('save',{graph});open({...saved,graph});
        });}}/></label>
      </div></div>}
    {!!(error||q.error||lib.error)&&<p className="text-rose-500" role="alert">{String(error||q.error||lib.error)}</p>}
    {q.loading&&!q.rows.length?<p>Loading…</p>:!q.rows.length&&<p className="p-6 text-center opacity-60">{flows?'No saved workflows yet.':'No executions here yet.'}</p>}
    {q.rows.map(row=>{
      const button=(action:string,title:string,extra={})=><Button size="sm" variant="secondary" disabled={busy} onClick={()=>void act(()=>command(action,{id:row.id,revision:row.revision,...extra}))}>{title}</Button>;
      return <div key={row.id} className="rounded-xl border border-[var(--border-card)] p-3">
        <div className="flex flex-wrap items-center gap-2"><div className="mr-auto"><strong>{row.name}</strong><p className="mt-1 opacity-70">{flows?`Draft v${row.revision} · ${row.completed}/${row.runs} completed`:`${row.ref} · v${row.revision} · ${ist(row.state==='waiting'?row.due:row.stamp)} IST`}</p></div>
          {flows?<>
            {row.enabled&&row.slot&&<span>Next scan · {ist(row.slot)} IST</span>}
            <Badge tone={row.enabled?'success':'neutral'}>{row.enabled?`Live v${row.live}`:row.live?'Paused':'Draft'}</Badge>
            {!!row.live&&(row.enabled?button('pause','Pause'):button('resume','Resume'))}
            <Button size="sm" disabled={busy||!library} onClick={()=>void act(async()=>open(await getDraft(row.id)))}>Edit</Button>
          </>:<>
            <Badge tone={row.state==='complete'?'success':'neutral'}>{row.state}</Badge>
            {row.state==='waiting'&&button('suspend','Pause')}
            {row.state==='approval'&&button('approve','Approve')}
            {['paused','held'].includes(row.state)&&button('retry','Retry')}
            {['waiting','approval','paused','held'].includes(row.state)&&button('cancel','Cancel')}
          </>}
        </div>
        {(row.reason||row.error)&&<p className="my-2 text-amber-600">{row.reason||row.error}</p>}
        {row.reason?.startsWith('Consent required')&&<div className="flex gap-2"><input className={inputClass} placeholder="Opt-in date and source" value={proof} onChange={e=>setProof(e.target.value)}/>{proof.trim().length>=8&&button('consent','Record consent',{evidence:proof})}</div>}
        {flows&&!!row.enabled&&row.manual===1&&<div className="flex gap-2"><input className={inputClass} placeholder="CRM record ID" value={ref} onChange={e=>setRef(e.target.value)}/>{button('manual','Run live',{ref})}</div>}
        {!flows&&<details className="mt-2"><summary className="cursor-pointer">Step trace · {row.node}</summary>{JSON.parse(row.trace).map((s:Trace,i:number)=><p className="mt-2" key={i}>{ist(s.at)} · {s.kind} → {s.result}</p>)}</details>}
      </div>;
    })}
    {!!q.total&&<Pager page={q.page} limit={q.limit} total={q.total} totalPages={q.totalPages} onPage={q.setPage} noun={flows?'workflows':'runs'}/>}
    {flows&&<><div className="flex justify-between"><button onClick={()=>setLegacy(!legacy)}>Existing messaging rules {legacy?'−':'+'}</button>
      <button className="text-rose-500" onClick={()=>{if(window.confirm('Pause all visual workflows?'))void act(()=>command('pauseAll'));}}>Pause all workflows</button></div>
      {legacy&&<Messaging account={account} templates={false}/>}
      {draft&&library&&<Builder initial={draft} library={library} accounts={accounts} close={()=>{open(null);q.refresh();}}/>}</>}
  </div>;
}
