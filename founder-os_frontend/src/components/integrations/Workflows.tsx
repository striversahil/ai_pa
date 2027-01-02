"use client";
import dynamic from 'next/dynamic';
import {useEffect,useState} from 'react';
import {Workflow,Play,Plus} from 'lucide-react';
import { Button,Pager,Badge } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import { useLiveQuery } from '@/hooks/useLiveData';
import {getFacets,getLibrary,path,getDraft,getRun,starters,templateLibrary,command,type Draft,type Graph,type Trace,type ListRow} from '@/integrations/workflows';
import { inputClass,selectClass } from './gateway-ui';
import { WorkflowAccess } from './WorkflowAccess';
import { WorkflowStarterRecipient } from './WorkflowStarterRecipient';
import { WorkflowDiffView } from './WorkflowDiff';
import { WorkflowDependenciesView } from './WorkflowDependencies';
import { WorkflowExecutionView } from './WorkflowExecution';
import { WorkflowStartDialog } from './WorkflowStartDialog';
import { blankGraph,recordName,STARTED_ELSEWHERE } from '@/integrations/workflow-triggers';
import { formPath } from '@/integrations/workflow-starts';
import { withConnection } from '@/integrations/workflow-catalog';
import { fmtIstDateTime as ist } from '@/lib/format';
import { Messaging } from './Messaging';

const Builder=dynamic(()=>import('./WorkflowBuilder').then(m=>m.WorkflowBuilder),{ssr:false});
export function Workflows({kind='flows',account='',accounts=[],group='',embedded=false,openId='',onOpened}:{kind?:string;account?:string;accounts?:string[];group?:string;embedded?:boolean;openId?:string;onOpened?:()=>void}) {
  const flows=kind==='flows';
  const [filters,filter]=useState<Record<string,string>>({}),[access,organize]=useState<ListRow>();
  const q=usePagedQuery<ListRow>(path,{events:['integrations'],filters:{kind,group,...filters}});
  const lib=useLiveQuery(getLibrary,{events:[],deps:[]});
  const facets=useLiveQuery(getFacets,{events:['integrations'],deps:[]});
  const [draft,open]=useState<Draft|null>(null),[error,warn]=useState(''),[told,tell]=useState(''),[busy,lock]=useState(false);
  const [proof,setProof]=useState(''),[starting,begin]=useState<ListRow>();
  const [legacy,setLegacy]=useState(false),[asking,ask]=useState<Graph>();
  const [selected,select]=useState<string[]>([]),[bulkFolder,setBulkFolder]=useState(''),[bulkLabel,setBulkLabel]=useState('');
  const [renameFrom,setRenameFrom]=useState(''),[renameTo,setRenameTo]=useState('');
  const [diff,compare]=useState<ListRow>(),[deps,depend]=useState<ListRow>(),[inspect,viewRun]=useState<ListRow>();
  async function act(fn:()=>Promise<unknown>) {
    warn('');tell('');lock(true);try{await fn();q.refresh();}catch(e){warn(e instanceof Error?e.message:'Workflow unavailable');}finally{lock(false);}
  }
  useEffect(()=>{
    if(!openId) return;
    let live=true;
    warn('');lock(true);
    getDraft(openId).then(d=>{
      if(live) open({...d,rights:d.rights||['view','edit','publish','run']});
      onOpened?.();
    }).catch(e=>{if(live)warn(e instanceof Error?e.message:String(e));onOpened?.();}).finally(()=>{if(live)lock(false);});
    return ()=>{live=false;};
  },[openId]);
  // Staging has no minute check, so a schedule or CRM event trigger is checked by hand.
  async function checkNow(row:ListRow) {
    const {started,runId}=await command('checkTrigger',{id:row.id});
    if(!started) return tell(`${row.name}: nothing to run. ${row.slot?'No record matches its conditions.':'Nothing matching has happened since the last check.'}`);
    tell(`${row.name}: started ${started} run${started>1?'s':''}. Nothing was sent.`);
    const run=runId?await getRun(runId):undefined;if(run) viewRun(run);
  }
  async function bulk(op:string,extra:Record<string,unknown>={}) {
    await act(async()=>{await command('bulk',{op,ids:selected,...extra});select([]);});
  }
  const chosen=q.rows.filter(r=>selected.includes(r.id));
  const all=(fn:(r:ListRow)=>boolean)=>chosen.length>0&&chosen.every(fn);
  const canArchive=all(r=>r.rights.includes('publish')&&!r.archived);
  const canRestore=all(r=>r.rights.includes('publish')&&!!r.archived);
  const canPause=all(r=>r.rights.includes('publish')&&!r.archived&&!!r.enabled);
  const canResume=all(r=>r.rights.includes('publish')&&!r.archived&&!r.enabled&&!!r.live);
  const toggleSelect=(id:string)=>select(selected.includes(id)?selected.filter(v=>v!==id):[...selected,id]);
  const library=lib.data;
  const root=library?.root;
  // The Integrations page names a connection; on /workflows the library supplies them.
  const connections=accounts.length?accounts:library?.accounts||[],connection=account||connections[0]||'';
  if(library?.empty) return <p>No workflows have been shared with your roles yet.</p>;
  const states=flows?['draft','live','paused']:['waiting','held','approval','paused','running','complete','stopped','uncertain'];
  const set=(key:string,value:string)=>filter({...filters,[key]:value});
  return <div className="space-y-3 text-xs text-[var(--text-primary)]">
    <header className="flex flex-wrap items-center gap-2">
      <Workflow className="text-indigo-500"/><h2 className="mr-auto text-base font-bold">{flows?group==='sla'?'SLA workflows':'My workflows':kind==='scheduled'?'Upcoming workflow steps':'Execution history'} · {q.total}</h2>
      {library?.sandbox&&<Badge tone="warning">Sandbox · nothing is sent</Badge>}
      <input className={`${inputClass} max-w-52`} placeholder={flows?'Search workflows':'Search record, state or flow'} value={q.q} onChange={e=>q.setQ(e.target.value)}/>
      <Button size="sm" variant="secondary" onClick={q.refresh}>Refresh{q.changes?` (${q.changes})`:''}</Button>
      {flows&&root&&<Button size="sm" icon={<Plus size={14}/>} onClick={()=>open({graph:group==='sla'?starters('').at(-1)!:library.features?.visualEditor?blankGraph():starters(connection)[0]})}>New workflow</Button>}
    </header>
    <div className="flex flex-wrap gap-2">
      <select aria-label="Status" className={`${selectClass} max-w-40`} value={filters.state||''} onChange={e=>set('state',e.target.value)}><option value="">All statuses</option>{states.map(s=><option key={s}>{s}</option>)}</select>
      {flows&&<select aria-label="Archive filter" className={`${selectClass} max-w-40`} value={filters.archived||''} onChange={e=>set('archived',e.target.value)}><option value="">Active</option><option value="1">Archived</option><option value="all">Active + archived</option></select>}
      {root&&<select aria-label="Owner" className={`${selectClass} max-w-48`} value={filters.owner||''} onChange={e=>set('owner',e.target.value)}><option value="">All owners</option>{library.owners?.map(u=><option key={u.id} value={u.id}>{u.name||u.email}</option>)}</select>}
      <select aria-label="Filter folder" className={`${selectClass} max-w-40`} value={filters.folder||''} onChange={e=>set('folder',e.target.value)}>
        <option value="">All folders</option>{facets.data?.folders.map(f=><option key={f.name} value={f.name}>{f.name} · {f.count}</option>)}
      </select>
      <select aria-label="Filter label" className={`${selectClass} max-w-40`} value={filters.label||''} onChange={e=>set('label',e.target.value)}>
        <option value="">All labels</option>{facets.data?.labels.map(l=><option key={l.name} value={l.name}>#{l.name} · {l.count}</option>)}
      </select>
      {flows&&<>
        <select aria-label="Classification" className={`${selectClass} max-w-48`} value={filters.classification||''} onChange={e=>set('classification',e.target.value)}>
          <option value="">All classifications</option>{['general-automation','task-automation','sla-policy','escalation-policy','notification-policy','event-resolution','sub-workflow'].map(c=><option key={c} value={c}>{c.replace(/-/g,' ')}</option>)}
        </select>
        <select aria-label="Trigger source" className={`${selectClass} max-w-40`} value={filters.trigger||''} onChange={e=>set('trigger',e.target.value)}>
          <option value="">All triggers</option>{['quotation','customer','enquiry','order','dispatch','payments','work','lead','inbox','event','input'].map(t=><option key={t} value={t}>{t==='input'?'no CRM record':t}</option>)}
        </select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={filters.failed==='1'} onChange={e=>set('failed',e.target.checked?'1':'')}/> Requires attention</label>
        <button className={`rounded px-2 py-1 ${filters.mine==='1'?'bg-indigo-500/15 text-indigo-500':''}`} onClick={()=>set('mine',filters.mine==='1'?'':'1')}>My workflows</button>
        <button className={`rounded px-2 py-1 ${filters.shared==='1'?'bg-indigo-500/15 text-indigo-500':''}`} onClick={()=>set('shared',filters.shared==='1'?'':'1')}>Shared with me</button>
        <input aria-label="Used by employee" className={`${inputClass} max-w-44`} placeholder="Uses employee ID" defaultValue={filters.employee||''} onBlur={e=>set('employee',e.target.value.trim())}/>
      </>}
      {root&&flows&&<label className="flex items-center gap-1">Rename folder
        <input aria-label="Folder to rename" className={`${inputClass} max-w-28`} placeholder="Old name" value={renameFrom} onChange={e=>setRenameFrom(e.target.value)}/>
        <input aria-label="New folder name" className={`${inputClass} max-w-28`} placeholder="New name" value={renameTo} onChange={e=>setRenameTo(e.target.value)}/>
        <button disabled={!renameFrom.trim()||!renameTo.trim()||busy} className="text-indigo-500" onClick={()=>void act(async()=>{await command('renameFolder',{from:renameFrom.trim(),to:renameTo.trim()});setRenameFrom('');setRenameTo('');facets.refresh();})}>Rename</button>
      </label>}
      <button onClick={()=>{filter({});q.setQ('');select([]);}}>Clear filters</button>
    </div>
    {flows&&selected.length>0&&<div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-2">
      <strong className="mr-auto">{selected.length} selected</strong>
      {canArchive&&<Button size="sm" variant="secondary" disabled={busy} onClick={()=>void bulk('archive')}>Archive</Button>}
      {canRestore&&<Button size="sm" variant="secondary" disabled={busy} onClick={()=>void bulk('restore')}>Restore</Button>}
      {canPause&&<Button size="sm" variant="secondary" disabled={busy} onClick={()=>void bulk('pause')}>Pause</Button>}
      {canResume&&<Button size="sm" variant="secondary" disabled={busy} onClick={()=>void bulk('resume')}>Resume</Button>}
      {root&&<>
        <input aria-label="Bulk folder" className={`${inputClass} max-w-40`} placeholder="Move to folder" value={bulkFolder} onChange={e=>setBulkFolder(e.target.value)}/>
        {bulkFolder.trim()&&<Button size="sm" variant="secondary" disabled={busy} onClick={()=>void bulk('move',{folder:bulkFolder})}>Move</Button>}
        <input aria-label="Bulk labels" className={`${inputClass} max-w-44`} placeholder="Labels, comma separated" value={bulkLabel} onChange={e=>setBulkLabel(e.target.value)}/>
        {bulkLabel.trim()&&<><Button size="sm" variant="secondary" disabled={busy} onClick={()=>void bulk('addLabels',{labels:bulkLabel.split(',').map(v=>v.trim()).filter(Boolean)})}>Add labels</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={()=>void bulk('removeLabels',{labels:bulkLabel.split(',').map(v=>v.trim()).filter(Boolean)})}>Remove labels</Button></>}
      </>}
      <button onClick={()=>select([])}>Clear selection</button>
    </div>}
    {flows&&root&&<div className="rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-4">
      <strong>Start from a recipe</strong><p className="mb-3 mt-1 opacity-70">Choose any example, then adjust the trigger, filters, timing and messages on the canvas.</p>
      <div className="flex flex-wrap gap-2">{[...templateLibrary('').map(t=>({graph:t.graph,description:t.description,category:t.category,ask:t.ask})),...starters('').slice(1).map(g=>withConnection(g,[connection].filter(Boolean))).map(graph=>({graph,description:'',category:'',ask:false}))].filter(v=>!group||(group==='sla'?v.category==='sla'||v.graph.nodes.some(n=>n.kind==='sla'):!v.graph.nodes.some(n=>n.kind==='sla'))).map(item=><button key={item.graph.name} title={item.description} className="rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2 text-left font-semibold hover:border-indigo-500" onClick={()=>item.ask?ask(item.graph):open({graph:item.graph})}>{item.graph.name}{item.description&&<span className="mt-0.5 block max-w-56 text-[10px] font-normal opacity-60">{item.description}</span>}</button>)}
        <label className="cursor-pointer p-2 text-indigo-500">Import JSON<input type="file" accept=".json" hidden onChange={e=>{const file=e.target.files?.[0];if(file)void act(async()=>{
          if(file.size>75000)throw Error('File too large');
          const graph=JSON.parse(await file.text());
          const saved=await command('save',{graph});open({...saved,graph});
        });}}/></label>
      </div></div>}
    {!!(error||q.error||lib.error)&&<p className="text-rose-500" role="alert">{String(error||q.error||lib.error)}</p>}
    {!!told&&<p role="status" className="rounded-lg bg-indigo-500/10 p-2.5">{told}</p>}
    {q.loading&&!q.rows.length?<p>Loading…</p>:!q.rows.length&&<p className="p-6 text-center opacity-60">{flows?'No saved workflows yet.':'No executions here yet.'}</p>}
    {q.rows.map(row=>{
      const publish=row.rights.includes('publish'),run=row.rights.includes('run');
      const button=(action:string,title:string,extra={})=><Button size="sm" variant="secondary" disabled={busy} onClick={()=>void act(()=>command(action,{id:row.id,revision:row.revision,...extra}))}>{title}</Button>;
      const archived=!!row.archived;
      return <div key={row.id} className="rounded-xl border border-[var(--border-card)] p-3">
        <div className="flex flex-wrap items-center gap-2">
          {flows&&(publish||root)&&<input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.includes(row.id)} onChange={()=>toggleSelect(row.id)}/>}
          <div className="mr-auto"><strong>{row.name}</strong><p className="mt-1 opacity-70">{flows?`Draft v${row.revision} · ${row.completed}/${row.runs} completed`:`${recordName(row.ref)} · v${row.revision} · ${ist(row.state==='waiting'?row.due:row.stamp)} IST`}</p></div>
          {flows?<>
            {row.enabled&&row.slot&&<span>Next scan · {ist(row.slot)} IST</span>}
            {archived?<Badge tone="neutral">Archived</Badge>:<Badge tone={row.enabled?'success':'neutral'}>{row.enabled?`Live v${row.live}`:row.live?'Paused':'Draft'}</Badge>}
            {!archived&&!!row.live&&publish&&(row.enabled?button('pause','Pause'):button('resume','Resume'))}
            {run&&!archived&&!!row.enabled&&row.manual===1&&<Button size="sm" icon={<Play size={13}/>} disabled={busy||!library} onClick={()=>begin(row)}>Run</Button>}
            {root&&!archived&&!!row.enabled&&row.startsBy==='custom'&&<Button size="sm" icon={<Play size={13}/>} disabled={busy} onClick={()=>begin(row)}>Send event</Button>}
            {!archived&&!!row.enabled&&row.startsBy==='form'&&<Button size="sm" variant="secondary" onClick={()=>window.open(formPath(row.id),'_blank','noopener')}>Open form</Button>}
            {run&&!archived&&!!row.enabled&&row.manual===0&&!STARTED_ELSEWHERE.includes(row.startsBy||'')&&library?.sandbox&&<Button size="sm" icon={<Play size={13}/>} disabled={busy} title={row.slot?'Run as if its set time were now':'Look for matching CRM changes since the last check'} onClick={()=>void act(()=>checkNow(row))}>{row.slot?'Run as if due now':'Check now'}</Button>}
            {publish&&!archived&&button('archive','Archive')}
            {publish&&archived&&button('restore','Restore')}
            {root&&<Button size="sm" variant="secondary" onClick={()=>organize(row)}>Organize</Button>}
            <Button size="sm" variant="secondary" disabled={busy} onClick={()=>void act(async()=>{await command('duplicate',{id:row.id});})}>Duplicate</Button>
            <Button size="sm" disabled={busy||!library} onClick={()=>void act(async()=>open({...await getDraft(row.id),rights:row.rights}))}>{row.rights.includes('edit')?'Edit':'View'}</Button>
          </>:<>
            <Badge tone={row.state==='complete'?'success':'neutral'}>{row.state}</Badge>
            {run&&row.state==='waiting'&&button('suspend','Pause')}
            {root&&row.state==='approval'&&button('approve','Approve')}
            {run&&['paused','held'].includes(row.state)&&button('retry',row.state==='paused'?'Resume':'Retry step')}
            {run&&['waiting','approval','paused','held'].includes(row.state)&&button('cancel','Cancel')}
            <Button size="sm" variant="secondary" onClick={()=>viewRun(row)}>Inspect</Button>
          </>}
        </div>
        {(row.reason||row.error)&&<p className="my-2 text-amber-600">{row.reason||row.error}</p>}
        <div className="mt-2 flex flex-wrap gap-2 opacity-75">{row.ownerName||'Root'}{row.folder&&<button onClick={()=>set('folder',row.folder)}> / {row.folder}</button>}{row.labels.map(l=><button key={l} className="rounded bg-indigo-500/10 px-2" onClick={()=>set('label',l)}>#{l}</button>)}</div>
        {flows&&<div className="mt-2 flex flex-wrap gap-3">
          <button className="text-indigo-500" onClick={()=>compare(row)}>Version changes</button>
          <button className="text-indigo-500" onClick={()=>depend(row)}>Dependencies</button>
        </div>}
        {root&&row.reason?.startsWith('Consent required')&&<div className="flex gap-2"><input className={inputClass} placeholder="Opt-in date and source" value={proof} onChange={e=>setProof(e.target.value)}/>{proof.trim().length>=8&&button('consent','Record consent',{evidence:proof})}</div>}
                {!flows&&<details className="mt-2"><summary className="cursor-pointer">Step trace · {row.node} · {row.id}</summary>{JSON.parse(row.trace).map((s:Trace,i:number)=><details className="mt-2 rounded-lg bg-[var(--bg-input)] p-2" key={i}>
          <summary className="cursor-pointer break-words">{i+1}. {ist(s.at)} · {s.kind} {s.iteration&&`[${s.iteration}]`} · {s.outcome||s.port} → {s.result}</summary>
          <pre className="whitespace-pre-wrap break-all">{s.id} → {s.port}{'\n'}Input snapshot: {s.input||'—'}{'\n'}Output snapshot: {s.output||'—'}</pre>
        </details>)}</details>}
      </div>;
    })}
    {!!q.total&&<Pager page={q.page} limit={q.limit} total={q.total} totalPages={q.totalPages} onPage={q.setPage} noun={flows?'workflows':'runs'}/>}
    {asking&&library&&<WorkflowStarterRecipient graph={asking} library={library} close={()=>ask(undefined)} use={graph=>{ask(undefined);open({graph});}}/>}
    {access&&library&&<WorkflowAccess row={access} library={library} close={()=>{organize(undefined);q.refresh();}}/>}
    {diff&&<WorkflowDiffView id={diff.id} name={diff.name} onClose={()=>compare(undefined)}/>}
    {deps&&<WorkflowDependenciesView id={deps.id} name={deps.name} onClose={()=>depend(undefined)}/>}
    {starting&&library&&<WorkflowStartDialog row={starting} library={library} close={()=>begin(undefined)} started={run=>{begin(undefined);viewRun(run);q.refresh();}}/>}
    {inspect&&<WorkflowExecutionView row={inspect} close={()=>viewRun(undefined)}/>}
    {flows&&<>{root&&embedded&&<div className="flex justify-between"><button onClick={()=>setLegacy(!legacy)}>Existing messaging rules {legacy?'−':'+'}</button>
      <button className="text-rose-500" onClick={()=>{if(window.confirm('Pause all visual workflows?'))void act(()=>command('pauseAll'));}}>Pause all workflows</button></div>}
      {legacy&&<Messaging account={account} templates={false}/>}
      {draft&&library&&<Builder initial={draft} library={library} accounts={connections} close={()=>{open(null);q.refresh();}}/>}</>}
  </div>;
}
