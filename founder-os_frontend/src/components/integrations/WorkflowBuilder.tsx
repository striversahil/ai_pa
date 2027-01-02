"use client";
import { useEffect,useState,useRef,useMemo } from 'react';
import { ReactFlow,Background,Controls,MiniMap,Handle,Position,MarkerType } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Clock3,GitBranch,Zap,Mail,MessageCircle,Megaphone,Bell,SquareCheck,StickyNote,Octagon,Hand,Undo2,Redo2,Play,Plus,
  Sparkles,Repeat,Hourglass,Database,Pencil,Workflow as WorkflowIcon,Braces,Merge,AlarmClock,ListFilter,LayoutGrid,Search } from 'lucide-react';
import { Button,Modal } from '@/components/ui';
import { useUnsavedWork } from '@/hooks/useUnsavedWork';
import { command,crmGraph,crmNode,getCases,getDraft,labels,makeStep,ports,type Draft,type Graph,type Library,type Step,type Trace } from '@/integrations/workflows';
import { useWorkflowEditor } from '@/integrations/useWorkflowEditor';
import { edgeId,insertOnEdge } from '@/integrations/workflow-editor';
import { testInput,type RecordChoice } from '@/integrations/useWorkflowPreview';
import { WorkflowMapping } from './WorkflowMapping';
import { Inspector } from './WorkflowInspector';
import { inputClass,selectClass,textareaClass } from './gateway-ui';

const icons:Record<string,typeof Zap>={trigger:Zap,wait:Clock3,wait_event:Hourglass,condition:GitBranch,filter:ListFilter,foreach:Repeat,search:Database,update:Pencil,set_output:Braces,run_workflow:WorkflowIcon,ai:Sparkles,email:Mail,campaign:Megaphone,whatsapp:MessageCircle,task:SquareCheck,notify:Bell,note:StickyNote,approval:Hand,stop:Octagon};
function symbol(kind:string) {
  const Icon=kind==='merge'?Merge:kind==='sla'?AlarmClock:icons[kind]||Zap;
  const bg=kind==='trigger'?'bg-indigo-600':kind==='condition'?'bg-violet-600':['wait','wait_event','approval','note','foreach'].includes(kind)?'bg-amber-500':kind==='ai'?'bg-violet-600':kind==='stop'?'bg-slate-500':'bg-teal-600';
  return <span className={`inline-flex shrink-0 rounded-lg p-2 text-white ${bg}`}><Icon size={15}/></span>;
}
function tileText(n:Step) {
  if(n.kind==='trigger') return `${n.source} · ${n.mode==='schedule'?n.times:n.mode}`;
  if(n.kind==='condition') return n.rules?.map(r=>r.rules?'Group':[r.field,r.op,r.value].join(' ')).join(n.join==='any'?' OR ':' AND ');
  if(n.kind==='filter') return `${n.items||'records'} · ${(n.rules||[]).length} condition(s)`;
  if(n.kind==='wait') return `${n.amount} ${n.unit} ${n.time||''}`;
  if(n.kind==='wait_event') return n.rules?.map(r=>[r.field,r.op,r.value].filter(Boolean).join(' ')).join(' AND ')||'condition';
  if(n.kind==='foreach') return `${n.items||'records'} each`;
  if(n.kind==='search') return `${n.source||'customer'} filter`;
  if(n.kind==='update') return `${n.target||''} ${Object.keys(n.fields||{}).join(', ')}`;
  if(n.kind==='ai') return n.operation||'ai';
  if(n.kind==='run_workflow') return n.workflowId||'choose workflow';
  if(n.kind==='set_output') return `${(n.outputs||[]).length} value(s)`;
  if(n.kind==='approval') return n.body||'approval';
  return n.template?.name||n.subject||n.body||n.purpose||labels[n.kind];
}
function Tile({data}:{data:{step:Step;active:boolean;hit:boolean}}) {
  const n:Step=data.step;
  return <div className={`w-[205px] rounded-2xl border border-[var(--border-card)] p-3 shadow-sm ${n.kind==='note'?'bg-amber-100 text-slate-800':'bg-[var(--bg-card)]'} ${data.active?'ring-2 ring-indigo-500':data.hit?'ring-2 ring-teal-500':''}`}>
    {!['trigger','note'].includes(n.kind)&&<Handle type="target" position={Position.Left}/>}
    <div className="flex items-center gap-2">{symbol(n.kind)}<div className="min-w-0"><div className="text-[9px] uppercase tracking-wider opacity-60">{labels[n.kind]}</div><strong className="block truncate text-xs">{n.label||tileText(n)}</strong></div></div>
    {n.label&&<p className="mt-1 truncate text-[10px] opacity-70">{tileText(n)}</p>}
    {ports(n.kind).map((k,i,list)=>{const fail=['no','error','timeout'].includes(k);
      return <Handle title={k} key={k} id={k} type="source" position={Position.Right} style={{top:`${(i+.5)/list.length*100}%`,height:11,width:11,background:fail?'#e56e58':k==='done'?'#d99a1e':'#089e91'}}/>;})}
  </div>;
}
const nodeTypes={step:Tile};
const sample={now:'2027-01-04T10:00:00+05:30',client:'Example Industries',number:'TEST-1',status:'sent',total:150000,createdAt:'2027-01-04T10:00:00+05:30',email:'test@example.com',phone:null,overdueAmount:75000,replied:false,changes:{}};
export function WorkflowBuilder({initial,library,accounts,close}:{initial:Draft;library:Library;accounts:string[];close:()=>void}) {
  const [draft,setDraft]=useState(initial),[choice,choose]=useState<RecordChoice>();
  const [query,search]=useState('');
  const canEdit=!initial.rights||initial.rights.includes('edit');
  const canPublish=!initial.rights||initial.rights.includes('publish');
  const [testing,test]=useState(false),[json,fixture]=useState(JSON.stringify({...sample,work:{id:'T-1',title:'Call customer',assigneeId:'employee',status:'OPEN',createdAt:sample.now,dueAt:'2027-01-04T14:00:00+05:30'}},null,2));
  const [busy,lock]=useState(false),[notice,say]=useState(''),[trace,show]=useState<Trace[]>([]);
  const [findOpen,setFindOpen]=useState(false),[findQuery,setFindQuery]=useState('');
  const [validation,setValidation]=useState<{valid:boolean;errors:string[]}|null>(null);
  const [cases,casesSet]=useState<{name:string;sample:string}[]>([]),[caseName,caseTitle]=useState('');
  useEffect(()=>{if(!draft.id||!testing)return;let live=true;getCases(draft.id).then(rows=>{if(live)casesSet(rows);}).catch(()=>undefined);return()=>{live=false;};},[draft.id,testing]);
  const recoveryKey=`workflow-draft:${initial.id||`new:${initial.graph.name}`}`;
  const [recovery,setRecovery]=useState<{graph:Graph;at:string}|null>(()=>{
    if(typeof window==='undefined') return null;
    try {
      const saved=JSON.parse(localStorage.getItem(recoveryKey)||'null');
      return saved?.graph&&JSON.stringify(saved.graph)!==JSON.stringify(initial.graph)?saved:null;
    } catch { return null; }
  });
  const editor=useWorkflowEditor(initial.graph,()=>{show([]);say('');},busy,!canEdit,
    ()=>{if(canEdit&&dirty)void run(save);},()=>setFindOpen(true));
  const {graph:g,selection,update,root,change}=editor;
  const active=selection.length===1?selection[0]:undefined;
  const source=g.nodes.find(n=>n.kind==='trigger')!.source!;
  const record=choice?.source===source?choice:undefined;
  const flow=useRef<{screenToFlowPosition:(p:{x:number;y:number})=>{x:number;y:number}}|null>(null);
  const chosen=g.nodes.find(n=>n.id===active);
  const connections=g.edges.filter(e=>selection.includes(edgeId(e))).length;
  const selectedEdge=selection.length===1?g.edges.find(e=>edgeId(e)===selection[0]):undefined;
  const canCopy=g.nodes.some(n=>n.kind!=='trigger'&&selection.includes(n.id));
  const crmOnly=crmGraph(initial.graph)&&crmGraph(g);
  const dirty=!draft.id||g!==draft.graph;
  useUnsavedWork('workflow-builder',dirty||busy);
  useEffect(()=>{
    if(typeof window==='undefined'||!canEdit||busy) return;
    if(!dirty) {localStorage.removeItem(recoveryKey);return;}
    const timer=setTimeout(()=>{try {localStorage.setItem(recoveryKey,JSON.stringify({graph:g,at:new Date().toISOString()}));} catch { /* storage unavailable */ }},500);
    return ()=>clearTimeout(timer);
  },[g,dirty,busy,canEdit,recoveryKey]);
  function patch(p:Partial<Step>) {update({...g,nodes:g.nodes.map(n=>n.id===active?{...n,...p}:n)});}
  function add(kind:string,pos?:{x:number;y:number}) {
    if(!canEdit||!Object.hasOwn(labels,kind)||kind==='trigger'||(crmOnly&&!crmNode(kind))) return;
    const p=pos||flow.current?.screenToFlowPosition({x:window.innerWidth/2-110,y:window.innerHeight/2})||{x:200,y:100};
    const node=makeStep(kind,crypto.randomUUID(),p.x,p.y);
    update({...g,nodes:[...g.nodes,node]},[node.id]);test(false);
  }
  function insertBetween(kind:string) {
    if(!selectedEdge||!canEdit) return;
    const from=g.nodes.find(n=>n.id===selectedEdge.from),to=g.nodes.find(n=>n.id===selectedEdge.to);
    const node=makeStep(kind,crypto.randomUUID(),((from?.x||0)+(to?.x||240))/2,((from?.y||0)+(to?.y||0))/2);
    update(insertOnEdge(g,selectedEdge,node),[node.id]);test(false);
  }
  function pinOutput(node:string,output:unknown) {
    try {
      const data=JSON.parse(json);
      fixture(JSON.stringify({...data,pinned:{...(data.pinned||{}),[node]:output}},null,2));
      say(`Pinned output for ${node}. It will be reused when testing previews.`);
    } catch { say('Test JSON is invalid; fix it before pinning output'); }
  }
  function findNext() {
    const q=findQuery.trim().toLowerCase();if(!q) return;
    const match=g.nodes.find(n=>`${n.id} ${n.label||''} ${labels[n.kind]||n.kind}`.toLowerCase().includes(q));
    if(match){editor.select([match.id]);say(`Selected ${match.label||labels[match.kind]} (${match.id})`);}
  }
  async function openReview() {
    try { const result=await command('validate',{graph:g}) as unknown as {valid:boolean;errors:string[]};setValidation({valid:!!result.valid,errors:result.errors||[]});review(true); }
    catch(e){setValidation({valid:false,errors:[e instanceof Error?e.message:'Validation failed']});review(true);}
  }
  const nodes=useMemo(()=>g.nodes.map(n=>({id:n.id,type:'step',selected:selection.includes(n.id),position:{x:n.x,y:n.y},data:{step:n,active:selection.includes(n.id),hit:trace.some(s=>s.id===n.id)}})),[g,selection,trace]);
  async function run(fn:()=>Promise<void>) {
    lock(true);say('');try{await fn();}catch(e){say(e instanceof Error?e.message:'Could not complete action');}finally{lock(false);}
  }
  async function save() {
    const result=await command('save',{id:draft.id,revision:draft.revision,graph:g});
    setDraft({...draft,...result,graph:g});say('Draft saved');
  }
  function sampleForCase():Record<string,unknown> {
    if(record) return {record:{source:record.source,id:record.id,label:record.label||''}};
    try { return JSON.parse(json); } catch { throw new Error('Test JSON is invalid'); }
  }
  async function saveCase() {
    if(!draft.id) throw new Error('Save the draft before storing a test case');
    const name=caseName.trim();if(!name) throw new Error('Name the test case');
    await command('saveCase',{id:draft.id,name,sample:sampleForCase()});
    casesSet(await getCases(draft.id));caseTitle('');say(`Test case “${name}” saved`);
  }
  async function removeCase(name:string) {
    if(!draft.id) return;
    await command('removeCase',{id:draft.id,name});casesSet(await getCases(draft.id));
  }
  function loadCase(sampleText:string) {
    try {
      const sample=JSON.parse(sampleText) as Record<string, unknown>;
      const saved=sample.record as RecordChoice|undefined;
      if(saved?.id){choose({source:String(saved.source||source),id:String(saved.id),label:String(saved.label||saved.id)});show([]);}
      else {choose(undefined);fixture(JSON.stringify(sample,null,2));show([]);}
    } catch { say('That saved test case is not valid JSON'); }
  }
  const [confirm,review]=useState(false);
  return <Modal full title="Workflow builder" bodyClassName="flex min-h-0 flex-1 flex-col text-xs text-[var(--text-primary)]" onClose={()=>{if(!busy&&(!dirty||window.confirm('Discard unsaved changes?'))){if(typeof window!=='undefined')localStorage.removeItem(recoveryKey);close();}}}>
    <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border-card)] p-3">
      <input aria-label="Workflow name" readOnly={!canEdit} className={`${inputClass} max-w-60 font-bold`} value={g.name} onChange={e=>update({...g,name:e.target.value})}/>
      <span className="mr-auto text-xs font-semibold text-amber-600">{library.sandbox?'Sandbox':'Draft'} {dirty?'· unsaved':`v${draft.revision}`}</span>
      <button title="Undo" disabled={!editor.canUndo} onClick={()=>editor.history(true)}><Undo2 size={16}/></button>
      <button title="Redo" disabled={!editor.canRedo} onClick={()=>editor.history(false)}><Redo2 size={16}/></button>
      <button title="Find node (Ctrl/⌘ F)" onClick={()=>setFindOpen(!findOpen)}><Search size={15}/></button>
      {canEdit&&<button title="Auto-arrange nodes" disabled={busy} onClick={editor.layout}><LayoutGrid size={15}/></button>}
      {canEdit&&selectedEdge&&<button title="Insert a step on the selected connection" className="rounded bg-indigo-500/10 px-2 py-1 text-indigo-500" onClick={()=>insertBetween('wait')}>Insert wait</button>}
      {!!draft.versions?.length&&<select className={`${selectClass} max-w-32`} value="" onChange={e=>{const v=e.target.value;if(v)void run(async()=>update((await getDraft(draft.id!,v)).graph));}}><option value="">Restore…</option>{draft.versions.map(v=><option key={v.revision} value={v.revision}>Version {v.revision}</option>)}</select>}
      <a className="px-2" download="workflow.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(g,null,2))}`}>Export</a>
      {canEdit&&<Button size="sm" variant="secondary" disabled={busy||!dirty} onClick={()=>void run(save)}>Save draft</Button>}
      <Button size="sm" variant="secondary" icon={<Play size={13}/>} onClick={()=>test(!testing)}>{testing?'Configure':'Test workflow'}</Button>
      {canPublish&&<Button size="sm" disabled={busy||dirty||library.sandbox||!!draft.versions?.some(v=>v.revision===draft.revision)} onClick={()=>void openReview()}>Publish & activate</Button>}
    </header>
    {findOpen&&<div className="flex items-center gap-2 border-b border-[var(--border-card)] bg-[var(--bg-input)] px-4 py-2"><Search size={13}/><input autoFocus aria-label="Find a node" className={`${inputClass} max-w-64`} placeholder="Find node by name, ID or type" value={findQuery} onChange={e=>setFindQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')findNext();if(e.key==='Escape')setFindOpen(false);}}/><button className="text-indigo-500" onClick={findNext}>Find next</button><button className="ml-auto" onClick={()=>setFindOpen(false)}>Close</button></div>}
    {confirm&&<div className="space-y-2 bg-amber-100 p-3 text-amber-900">
      <div className="flex flex-wrap items-center gap-3"><strong>Publish v{draft.revision}</strong><span>Existing active executions keep their pinned version.</span>
        <span className="ml-auto">{g.nodes.length} nodes · {g.edges.length} connections</span></div>
      <div className="rounded-lg bg-white/50 p-2">
        <strong>Validation</strong>
        {validation?.valid?<p>✓ Graph, connections, expressions, recipients and node settings are valid.</p>:
          <ul className="list-disc pl-5 text-rose-700">{(validation?.errors||['Validation has not run']).map((e,i)=><li key={i}>{e}</li>)}</ul>}
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={busy||dirty||!validation?.valid} onClick={()=>void run(async()=>{await command('publish',{id:draft.id,revision:draft.revision});close();})}>Activate live</Button>
        <button onClick={()=>{review(false);}}>Cancel</button>
      </div>
    </div>}
    {!!notice&&<div role="status" className="bg-indigo-500/10 px-4 py-2">{notice}</div>}
    {recovery&&<div role="status" className="flex flex-wrap items-center gap-3 bg-amber-500/10 px-4 py-2 text-amber-700">Unsaved draft recovered from {new Date(recovery.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST.
      <Button size="sm" variant="secondary" onClick={()=>{update(recovery.graph);setRecovery(null);}}>Restore draft</Button>
      <button onClick={()=>{localStorage.removeItem(recoveryKey);setRecovery(null);}}>Discard recovery</button></div>}
    <div ref={root} className="flex min-h-0 flex-1">
      {canEdit&&<aside className="w-48 space-y-2 overflow-auto p-3"><strong>Node library</strong><p className="text-[10px] opacity-60">Drag or click to add</p>
        <input className={inputClass} type="search" placeholder="Search nodes" aria-label="Search nodes" value={query} onChange={e=>search(e.target.value)}/>
        {Object.keys(labels).slice(1).filter(k=>(!crmOnly||crmNode(k))&&!(source==='work'&&k==='task')&&!(library.root===false&&k==='run_workflow')
          &&`${k} ${labels[k]} ${{wait:'delay',foreach:'loop',condition:'branch',sla:'reminder breach escalation',notify:'notification'}[k]||''}`.toLowerCase().includes(query.trim().toLowerCase())).map(k=><button key={k} className="flex w-full items-center gap-2 rounded-xl p-1 text-left hover:bg-indigo-500/10" draggable onDragStart={e=>e.dataTransfer.setData('application/workflow',k)} onClick={()=>add(k)}>{symbol(k)}{labels[k]}</button>)}
        {!crmOnly&&<label>Connection<select className={selectClass} value={g.account} onChange={e=>update({...g,account:e.target.value})}><option value="">CRM only</option>{accounts.map(a=><option key={a}>{a}</option>)}</select></label>}
      </aside>}
      <div className="min-w-0 flex-1 bg-[var(--bg-input)]" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();add(e.dataTransfer.getData('application/workflow'),flow.current?.screenToFlowPosition({x:e.clientX,y:e.clientY}));}}>
        <ReactFlow key={draft.id||'draft'} nodeTypes={nodeTypes} nodes={nodes} fitView minZoom={0.15} maxZoom={1.5} deleteKeyCode={null}
          nodesDraggable={canEdit} nodesConnectable={canEdit} onInit={instance=>{flow.current=instance;}} onNodesChange={change} onEdgesChange={change}
          multiSelectionKeyCode={['Shift','Control','Meta']} selectionKeyCode={null}
          onConnect={c=>{const port=c.sourceHandle||'next';if(g.edges.some(e=>e.from===c.source&&e.port===port&&e.to!==c.target)&&!window.confirm('Replace the existing connection from this output?'))return;update({...g,edges:[...g.edges.filter(e=>e.from!==c.source||e.port!==port),{from:c.source,to:c.target,port}]});}}
          onEdgeDoubleClick={(_,edge)=>update({...g,edges:g.edges.filter(e=>edgeId(e)!==edge.id)})}
          edges={g.edges.map(e=>{
            const id=edgeId(e),selected=selection.includes(id);
            return {id,selected,source:e.from,target:e.to,sourceHandle:e.port,label:e.port==='next'?'':e.port,
              animated:trace.some(s=>s.id===e.from&&s.port===e.port),
              style:{stroke:selected?'var(--color-accent)':['no','error','timeout'].includes(e.port)?'#e56e58':e.port==='done'?'#d99a1e':'#089e91',strokeWidth:selected?4:2},
              markerEnd:{type:MarkerType.ArrowClosed}};
          })}>
          <Background gap={21}/><Controls/><MiniMap pannable zoomable/>
        </ReactFlow>
      </div>
      <aside className={`${chosen?"w-[760px] max-w-[68vw]":"w-[340px]"} space-y-4 overflow-auto border-l border-[var(--border-card)] p-4`}>
        {testing?<><strong>Testing playground</strong><p>Simulated time · no sends or CRM writes. {!record&&<>Use changes with a wait node ID to change fields after that delay. Child workflows use outputs.{'<nodeId>'}. {!crmOnly&&<>Sandbox AI uses ai.{'<nodeId>'}.</>}</>}</p>
          {record?<p>CRM · {record.label||record.id} <button className="text-indigo-500" onClick={()=>{choose(undefined);show([]);}}>Use test JSON</button></p>:
            <textarea aria-label="Test JSON" rows={16} className={`${textareaClass} font-mono`} value={json} onChange={e=>{fixture(e.target.value);show([]);}}/>}
          <Button size="sm" disabled={busy} onClick={()=>void run(async()=>{show([]);show((await command('test',{id:draft.id,...testInput(g,json,record)})).trace);})}>{record?'Simulate CRM record':'Simulate JSON'}</Button>
          {draft.id?<div className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
            <strong>Saved test cases</strong>
            <div className="flex gap-2"><input aria-label="Test case name" className={inputClass} placeholder="Case name" value={caseName} onChange={e=>caseTitle(e.target.value)}/>
              <Button size="sm" variant="secondary" disabled={busy||!caseName.trim()} onClick={()=>void run(saveCase)}>Save</Button></div>
            {!cases.length&&<p className="opacity-60">No saved cases yet.</p>}
            {cases.map(c=><div key={c.name} className="flex items-center gap-2"><button className="mr-auto truncate text-indigo-500" onClick={()=>loadCase(c.sample)}>{c.name}</button>
              <button className="text-rose-500" aria-label={`Delete ${c.name}`} onClick={()=>void run(()=>removeCase(c.name))}>Remove</button></div>)}
          </div>:<p className="opacity-60">Save the draft to store reusable test cases.</p>}
          {trace.map((s,i)=><button className={`block w-full rounded-xl p-3 text-left ${s.port==='error'?'bg-rose-500/10 text-rose-500':'bg-teal-500/10'}`} key={i} onClick={()=>{editor.select([s.id]);test(false);}}><b>{s.kind} · {s.id.slice(0,8)}</b><div>{s.result}</div><small>{new Date(s.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</small></button>)}
        </>:<>
          {chosen?<WorkflowMapping key={chosen.id} id={draft.id} allowRecords={library.root!==false} graph={g} node={chosen.id} source={source} keys={library.fields[source]||[]} json={json} record={record} choose={r=>{choose(r);show([]);}} onPin={pinOutput}>
            <fieldset disabled={!canEdit} className="min-w-0"><Inspector n={chosen} patch={patch} account={g.account} library={library} source={source} nodes={g.nodes}/></fieldset>
          </WorkflowMapping>:<p>{connections?(selection.length===1?'Connection selected':`${selection.length} selected · Start is protected`):selection.length?`${selection.length} nodes selected · Start is protected`:'Select a node to configure it.'}</p>}
          {canEdit&&(canCopy||connections>0)&&<div className="flex gap-3">{canCopy&&<button onClick={()=>editor.edit(true)}><Plus size={13} className="inline"/> Duplicate</button>}<button className="text-rose-500" onClick={()=>editor.edit(false)}>Remove {chosen?'node':'selection'}</button></div>}
        </>}
      </aside>
    </div>
    <footer className="border-t border-[var(--border-card)] p-2 text-center opacity-70">Shift + click to select · Ctrl/⌘ C/V/X copy, paste, cut · Ctrl/⌘ D duplicate · Ctrl/⌘ S save draft · Ctrl/⌘ F find · Delete remove · Ctrl/⌘ Z undo · Double-click a line to remove · Times in IST</footer>
  </Modal>;
}
