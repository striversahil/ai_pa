"use client";
import { useEffect,useState,useRef,useMemo } from 'react';
import { ReactFlow,Background,Controls,MiniMap,MarkerType } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Undo2,Redo2,Play,Plus,LayoutGrid,Search } from 'lucide-react';
import { Button,Modal } from '@/components/ui';
import { useUnsavedWork } from '@/hooks/useUnsavedWork';
import { command,getCases,getDraft,labels,makeStep,type Draft,type Graph,type Library,type Step } from '@/integrations/workflows';
import { useWorkflowRun } from '@/integrations/useWorkflowRun';
import { useWorkflowEditor } from '@/integrations/useWorkflowEditor';
import { useCanvasNodes } from '@/integrations/useCanvasNodes';
import { useBottomPanel,useSteadyView,FIT,reveal,ZOOM,type CanvasView } from '@/integrations/useBottomPanel';
import { edgeMenu,editable,nodeMenu,paneMenu,stepState,turnsOff,type CanvasAction,type MenuTarget } from '@/integrations/workflow-menu';
import { stepRuns,type StepTest } from '@/integrations/workflow-run';
import { workflowTestKey } from '@/integrations/workflow-data';
import { edgeId,editSelection,insertOnEdge } from '@/integrations/workflow-editor';
import { addAfter,entryStep,findEntry,mainShelf,openPorts,spotAfter,triggerShelf,withConnection,type Entry,type Spot } from '@/integrations/workflow-catalog';
import { setTrigger,sourceFields } from '@/integrations/workflow-triggers';
import { testInput,testStep,type RecordChoice } from '@/integrations/useWorkflowPreview';
import { WorkflowMapping } from './WorkflowMapping';
import { WorkflowNodeEditor } from './WorkflowNodeEditor';
import { stepName,symbol,Tile } from './WorkflowTile';
import { glyph,stepIcon } from './WorkflowGlyph';
import { WorkflowNodePanel } from './WorkflowNodePanel';
import { WorkflowCanvasTools } from './WorkflowCanvasTools';
import { WorkflowRuns } from './WorkflowRuns';
import { WorkflowCanvasEdge } from './WorkflowCanvasEdge';
import { WorkflowCanvasMenu } from './WorkflowCanvasMenu';
import { WorkflowRunConsole } from './WorkflowRunConsole';
import { Inspector } from './WorkflowInspector';
import { inputClass,selectClass,textareaClass } from './gateway-ui';

const nodeTypes={step:Tile};
const edgeTypes={step:WorkflowCanvasEdge};
const sample={now:'2027-01-04T10:00:00+05:30',client:'Example Industries',number:'TEST-1',status:'sent',total:150000,createdAt:'2027-01-04T10:00:00+05:30',email:'test@example.com',phone:'9876543210',overdueAmount:75000,replied:false,changes:{}};
export function WorkflowBuilder({initial,library,accounts,close}:{initial:Draft;library:Library;accounts:string[];close:()=>void}) {
  const [draft,setDraft]=useState(initial),[choice,choose]=useState<RecordChoice>();
  const [query,search]=useState('');
  const canEdit=!initial.rights||initial.rights.includes('edit');
  const canPublish=!initial.rights||initial.rights.includes('publish');
  const [legacyTesting,setLegacyTesting]=useState(false),[json,fixture]=useState(JSON.stringify({...sample,work:{id:'T-1',title:'Call customer',assigneeId:'employee',status:'OPEN',createdAt:sample.now,dueAt:'2027-01-04T14:00:00+05:30'}},null,2));
  const [busy,lock]=useState(false),[notice,say]=useState('');
  const {state:live,start,clear}=useWorkflowRun(),{trace}=live;
  const [findOpen,setFindOpen]=useState(false),[findQuery,setFindQuery]=useState('');
  const [validation,setValidation]=useState<{valid:boolean;errors:string[]}|null>(null);
  const visual=library.features?.visualEditor===true;
  // The visual builder keeps its panel as it was left; the older one swaps its side pane.
  const panel=useBottomPanel(),testing=visual?panel.state.open:legacyTesting;
  const test=(next:boolean)=>{if(!visual)setLegacyTesting(next);};
  const [editing,setEditing]=useState<string|undefined>();
  // A new workflow opens on the question that comes first: what starts it?
  const [fresh,setFresh]=useState(visual&&canEdit&&!initial.id&&initial.graph.nodes.length===1);
  const [libraryOpen,setLibraryOpen]=useState(fresh),[spot,setSpot]=useState<Spot>(),[tab,setTab]=useState<'editor'|'runs'>('editor');
  const [insertTarget,setInsertTarget]=useState<string|undefined>();
  const [nodeTests,setNodeTests]=useState<Record<string,StepTest>>({}),[testingStep,setTestingStep]=useState<string>();
  const [menu,openMenu]=useState<MenuTarget>(),[renaming,setRenaming]=useState<string>(),[addAt,setAddAt]=useState<{x:number;y:number}>();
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
  const editor=useWorkflowEditor(initial.graph,()=>{clear();say('');},busy||tab==='runs',!canEdit,
    ()=>{if(canEdit&&dirty)void run(save);},()=>setFindOpen(true),visual&&!editing?act:undefined);
  const {graph:g,selection,update,root,change}=editor;
  const active=selection.length===1?selection[0]:undefined;
  const source=g.nodes.find(n=>n.kind==='trigger')!.source!;
  const record=choice?.source===source?choice:undefined;
  const flow=useRef<CanvasView|null>(null),[canvas,setCanvas]=useState<HTMLDivElement|null>(null);
  useSteadyView(canvas,flow);
  const chosen=g.nodes.find(n=>n.id===active);
  const connections=g.edges.filter(e=>selection.includes(edgeId(e))).length;
  const selectedEdge=selection.length===1?g.edges.find(e=>edgeId(e)===selection[0]):undefined;
  const canCopy=g.nodes.some(n=>n.kind!=='trigger'&&selection.includes(n.id));
  const shelf=useMemo(()=>mainShelf(library,source),[library,source]);
  const [closeLibrary]=useState(()=>()=>{setLibraryOpen(false);setInsertTarget(undefined);setAddAt(undefined);setSpot(undefined);setFresh(false);});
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
    if(!canEdit||!Object.hasOwn(labels,kind)||kind==='trigger') return;
    const p=pos||flow.current?.screenToFlowPosition({x:window.innerWidth/2-110,y:window.innerHeight/2})||{x:200,y:100};
    const node=makeStep(kind,crypto.randomUUID(),p.x,p.y);
    update({...g,nodes:[...g.nodes,node]},[node.id]);test(false);
  }
  function insertBetween(kind:string,target?:string) {
    const edge=target?g.edges.find(e=>edgeId(e)===target):selectedEdge;
    if(!edge||!canEdit||!Object.hasOwn(labels,kind)||kind==='trigger') return;
    const from=g.nodes.find(n=>n.id===edge.from),to=g.nodes.find(n=>n.id===edge.to);
    const node=makeStep(kind,crypto.randomUUID(),((from?.x||0)+(to?.x||240))/2,((from?.y||0)+(to?.y||0))/2);
    update(insertOnEdge(g,edge,node),[node.id]);test(false);closeLibrary();
  }
  function startInsert(target?:string) {
    const id=target??(selectedEdge?edgeId(selectedEdge):undefined);
    if(!id||!canEdit) return;
    editor.select([id]);setInsertTarget(id);setLibraryOpen(true);
  }
  /** Put a step picked in the panel where it was asked for, connect it, then open its settings. */
  function pick(entry:Entry,dropped?:{x:number;y:number}) {
    if(!canEdit||busy) return;
    if(entry.trigger) {
      const start=g.nodes.find(n=>n.kind==='trigger')!.id;
      update(setTrigger(g,entry.trigger),[start]);closeLibrary();setEditing(start);return;
    }
    if(!entry.kind) return;
    const edge=insertTarget?g.edges.find(e=>edgeId(e)===insertTarget):undefined,ends=edge&&[edge.from,edge.to].map(id=>g.nodes.find(n=>n.id===id)!);
    const at=dropped||addAt||(ends?{x:(ends[0].x+ends[1].x)/2,y:(ends[0].y+ends[1].y)/2}
      :flow.current?.screenToFlowPosition({x:window.innerWidth/2-85,y:window.innerHeight/2-60})||{x:200,y:100});
    const node=entryStep(entry,at.x,at.y),after=dropped||addAt?undefined:spot||spotAfter(g,selection);
    const next=edge&&!dropped&&entry.kind!=='note'?insertOnEdge(g,edge,node):after?addAfter(g,after,node):{...g,nodes:[...g.nodes,node]};
    update(withConnection(next,accounts),[node.id]);closeLibrary();
    reveal(flow.current,canvas,next.nodes.find(n=>n.id===node.id)!);
    if(!dropped&&!['note','stop'].includes(entry.kind)) setEditing(node.id);
  }
  /** Buttons drawn on a step: its hover toolbar and the + after it. */
  function tileClick(target:EventTarget,id:string) {
    const button=target instanceof Element?target.closest<HTMLElement>('[data-act],[data-port]'):null;
    if(!button||busy) return;
    const {act:action,port}=button.dataset;
    if(action==='test') void run(async()=>{await testNode(id);});
    if(!canEdit) return;
    if(port) {closeLibrary();setSpot({from:id,port});setLibraryOpen(true);}
    if(action==='toggle') editor.patch([id],{disabled:!g.nodes.find(n=>n.id===id)?.disabled});
    if(action==='delete') {const next=editSelection({graph:g,selection:[id]},false);if(next) update(next.graph,[]);}
  }
  function pinOutput(node:string,output:unknown) {
    try {
      const data=JSON.parse(json);
      fixture(JSON.stringify({...data,pinned:{...(data.pinned||{}),[node]:output}},null,2));
      say(`Pinned output for ${node}. It will be reused when testing previews.`);
    } catch { say('Test JSON is invalid; fix it before pinning output'); }
  }
  function unpinOutput(node:string) {
    try {
      const data=JSON.parse(json);const pinned={...(data.pinned||{})};delete pinned[node];
      fixture(JSON.stringify({...data,pinned},null,2));say(`Unpinned output for ${node}`);
    } catch { say('Test JSON is invalid; fix it before unpinning output'); }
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
  const openEditor=(id:string)=>{if(!visual)return;editor.select([id]);setEditing(id);setLibraryOpen(false);};
  const graphKey=useMemo(()=>workflowTestKey(g,json,record?.id||''),[g,json,record]);
  // A full run owns the canvas; otherwise each step shows its own last test.
  const runs=useMemo(()=>live.running||live.seq?live.nodes:stepRuns(nodeTests,graphKey,testingStep),[live,nodeTests,graphKey,testingStep]);
  const pinned=useMemo(()=>{try{return Object.keys(JSON.parse(json)?.pinned||{});}catch{return [];}},[json]);
  const open=useMemo(()=>canEdit?openPorts(g):{},[g,canEdit]);
  const {nodes,onNodesChange}=useCanvasNodes(g,{selection,visual,runs,pinned,renaming,open},{
    onEdit:openEditor,onMenu:(id,at)=>{editor.select([id]);openMenu({kind:'node',...at});},
    onRename:(id,label)=>{setRenaming(undefined);if(label?.trim())editor.patch([id],{label:label.trim()});},
  },change);
  const edges=useMemo(()=>g.edges.map(e=>{
    const id=edgeId(e),selected=selection.includes(id),crossed=live.crossed.includes(id);
    const color=selected?'var(--color-accent)':crossed?'#16a34a':visual&&e.port!=='error'?'#94a3b8':['no','error','timeout'].includes(e.port)?'#e56e58':e.port==='done'?'#d99a1e':'#089e91';
    return {id,selected,type:visual?'step':undefined,data:visual?{canEdit,onInsert:(target:string)=>{editor.select([target]);setInsertTarget(target);setLibraryOpen(true);}}:undefined,
      source:e.from,target:e.to,sourceHandle:e.port,label:e.port==='next'?'':e.port,
      animated:live.current===id,
      style:{opacity:live.crossed.length&&!crossed?.35:1,stroke:color,strokeWidth:visual?2:selected||crossed?4:2},
      markerEnd:{type:MarkerType.ArrowClosed,color}};
    // eslint-disable-next-line react-hooks/exhaustive-deps -- select only sets state
  }),[g.edges,selection,live.crossed,live.current,visual,canEdit]);
  async function testNode(id:string) {
    clear();setTestingStep(id);
    let next:StepTest;
    try {next={graphKey,result:await testStep(g,id,json,record,draft.id)};}
    catch(e) {next={graphKey,error:e instanceof Error?e.message:String(e)};}
    finally {setTestingStep(undefined);}
    setNodeTests(old=>({...old,[id]:next}));
    return next;
  }
  async function togglePin(id:string) {
    if(pinned.includes(id)) {unpinOutput(id);return;}
    if(record) {say('Pinned output works with test data. Switch from the CRM record to test JSON first.');return;}
    const saved=nodeTests[id],test=saved?.graphKey===graphKey&&saved.result?saved:await testNode(id);
    if(test.result) pinOutput(id,test.result.output);else say(`Could not pin: ${test.error}`);
  }
  /** Canvas actions that need more than the graph itself. Shared by keys and menus. */
  function act(action:CanvasAction,at?:{x:number;y:number}) {
    const steps=g.nodes.filter(n=>selection.includes(n.id)),one=steps.length===1?steps[0]:undefined;
    if(action==='open'&&one) openEditor(one.id);
    if(action==='rename'&&one) setRenaming(one.id);
    if(action==='test'&&one) void run(async()=>{await testNode(one.id);});
    if(action==='pin'&&one&&one.kind!=='note') void run(()=>togglePin(one.id));
    if(action==='toggle') editor.patch(editable(steps).filter(n=>n.kind!=='note').map(n=>n.id),{disabled:turnsOff(steps)});
    if(action==='note') add('note',at);
    if(action==='fit') void flow.current?.fitView(FIT);
    if(action==='panel') panel.toggle();
    if(action==='add') {closeLibrary();setAddAt(at);setLibraryOpen(true);}
    if(action==='insert') startInsert();
  }
  function rightClick(event:{clientX:number;clientY:number;preventDefault:()=>void;target:EventTarget|null},kind:MenuTarget['kind'],id?:string) {
    // Keep the browser's own menu where there is text to copy.
    if(event.target instanceof Element&&event.target.closest('[role=alert],input')) return;
    event.preventDefault();
    if(id&&!selection.includes(id)) editor.select([id]);
    openMenu({kind,x:event.clientX,y:event.clientY});
  }
  const picked=g.nodes.filter(n=>selection.includes(n.id)),only=picked.length===1?picked[0]:undefined;
  const entries=menu?.kind==='node'?nodeMenu(picked,{canEdit,busy,pinned,onRecord:!!record}):menu?.kind==='edge'?edgeMenu({canEdit,busy})
    :paneMenu({canEdit,busy,canPaste:editor.canPaste,canNote:true,selected:selection.length>0});
  async function run(fn:()=>Promise<void>) {
    lock(true);say('');try{await fn();}catch(e){say(e instanceof Error?e.message:'Could not complete action');}finally{lock(false);}
  }
  async function simulateRun(text=json) {
    const result=await start({id:draft.id,...testInput(g,text,record)});
    const failed=g.nodes.find(n=>n.id===result?.failure?.node);
    if(failed) {editor.select([failed.id]);say(`Test stopped at “${failed.label||labels[failed.kind]}”: ${result!.failure!.message}`);}
  }
  /** Answers from the test form become test data, then the draft runs on the canvas. */
  function testAnswers(input:Record<string,string>) {
    let data={};try{data=JSON.parse(json);}catch{ /* replaced by the answers */ }
    const text=JSON.stringify({...data,input},null,2);
    fixture(text);setEditing(undefined);void run(()=>simulateRun(text));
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
      if(saved?.id){choose({source:String(saved.source||source),id:String(saved.id),label:String(saved.label||saved.id)});clear();}
      else {choose(undefined);fixture(JSON.stringify(sample,null,2));clear();}
    } catch { say('That saved test case is not valid JSON'); }
  }
  const [confirm,review]=useState(false),[closeMenu]=useState(()=>()=>openMenu(undefined));
  return <Modal full title="Workflow builder" bodyClassName="flex min-h-0 flex-1 flex-col text-xs text-[var(--text-primary)]" onClose={()=>{if(!busy&&(!dirty||window.confirm('Discard unsaved changes?'))){if(typeof window!=='undefined')localStorage.removeItem(recoveryKey);close();}}}>
    <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border-card)] p-3">
      <input aria-label="Workflow name" readOnly={!canEdit} className={`${inputClass} max-w-60 font-bold`} value={g.name} onChange={e=>update({...g,name:e.target.value})}/>
      <span className="mr-auto text-xs font-semibold text-amber-600">{library.sandbox?'Sandbox':'Draft'} {dirty?'· unsaved':`v${draft.revision}`}</span>
      {visual&&<div role="tablist" aria-label="Workflow view" className="mr-auto flex rounded-lg bg-[var(--bg-input)] p-1">{(['editor','runs'] as const).map(k=><button key={k} type="button" role="tab" aria-selected={tab===k} className={`rounded-md px-3 py-1 font-semibold ${tab===k?'bg-[var(--bg-card)] shadow-sm':'opacity-65'}`} onClick={()=>{closeLibrary();setEditing(undefined);setTab(k);}}>{k==='editor'?'Editor':'Executions'}</button>)}</div>}
      <button title="Undo" disabled={!editor.canUndo} onClick={()=>editor.history(true)}><Undo2 size={16}/></button>
      <button title="Redo" disabled={!editor.canRedo} onClick={()=>editor.history(false)}><Redo2 size={16}/></button>
      <button title="Find node (Ctrl/⌘ F)" hidden={visual} onClick={()=>setFindOpen(!findOpen)}><Search size={15}/></button>
      {canEdit&&!visual&&<button title="Auto-arrange nodes" disabled={busy} onClick={editor.layout}><LayoutGrid size={15}/></button>}
      {canEdit&&selectedEdge&&(!visual?<button title="Insert a step on the selected connection" className="rounded bg-indigo-500/10 px-2 py-1 text-indigo-500" onClick={()=>insertBetween('wait')}>Insert wait</button>
        :<button title="Insert a step on the selected connection" className="rounded bg-indigo-500/10 px-2 py-1 text-indigo-500" onClick={()=>startInsert()}>Insert step…</button>)}
      {!!draft.versions?.length&&<select className={`${selectClass} max-w-32`} value="" onChange={e=>{const v=e.target.value;if(v)void run(async()=>update((await getDraft(draft.id!,v)).graph));}}><option value="">Restore…</option>{draft.versions.map(v=><option key={v.revision} value={v.revision}>Version {v.revision}</option>)}</select>}
      <a className="px-2" download="workflow.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(g,null,2))}`}>Export</a>
      {canEdit&&<Button size="sm" variant="secondary" disabled={busy||!dirty} onClick={()=>void run(save)}>Save draft</Button>}
      {!visual&&<Button size="sm" variant="secondary" icon={<Play size={13}/>} onClick={()=>test(!testing)}>{testing?'Configure':'Test workflow'}</Button>}
      {canPublish&&<Button size="sm" disabled={busy||dirty||!!draft.versions?.some(v=>v.revision===draft.revision)} onClick={()=>void openReview()}>{library.sandbox?'Publish to sandbox':'Publish & activate'}</Button>}
    </header>
    {findOpen&&<div className="flex items-center gap-2 border-b border-[var(--border-card)] bg-[var(--bg-input)] px-4 py-2"><Search size={13}/><input autoFocus aria-label="Find a node" className={`${inputClass} max-w-64`} placeholder="Find node by name, ID or type" value={findQuery} onChange={e=>setFindQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')findNext();if(e.key==='Escape')setFindOpen(false);}}/><button className="text-indigo-500" onClick={findNext}>Find next</button><button className="ml-auto" onClick={()=>setFindOpen(false)}>Close</button></div>}
    {confirm&&<div className="space-y-2 bg-amber-100 p-3 text-amber-900">
      <div className="flex flex-wrap items-center gap-3"><strong>Publish v{draft.revision}</strong><span>{library.sandbox?'Runs here only record messages, tasks and CRM changes. ':''}Existing active executions keep their pinned version.</span>
        <span className="ml-auto">{g.nodes.length} nodes · {g.edges.length} connections</span></div>
      <div className="rounded-lg bg-white/50 p-2">
        <strong>Validation</strong>
        {validation?.valid?<p>✓ Graph, connections, expressions, recipients and node settings are valid.</p>:
          <ul className="list-disc pl-5 text-rose-700">{(validation?.errors||['Validation has not run']).map((e,i)=><li key={i}>{e}</li>)}</ul>}
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={busy||dirty||!validation?.valid} onClick={()=>void run(async()=>{await command('publish',{id:draft.id,revision:draft.revision});close();})}>{library.sandbox?'Activate in sandbox':'Activate live'}</Button>
        <button onClick={()=>{review(false);}}>Cancel</button>
      </div>
    </div>}
    {!!notice&&<div role="status" className="bg-indigo-500/10 px-4 py-2">{notice}</div>}
    {recovery&&<div role="status" className="flex flex-wrap items-center gap-3 bg-amber-500/10 px-4 py-2 text-amber-700">Unsaved draft recovered from {new Date(recovery.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST.
      <Button size="sm" variant="secondary" onClick={()=>{update(recovery.graph);setRecovery(null);}}>Restore draft</Button>
      <button onClick={()=>{localStorage.removeItem(recoveryKey);setRecovery(null);}}>Discard recovery</button></div>}
    <div ref={root} className="relative flex min-h-0 flex-1">
      {canEdit&&!visual&&<aside className="w-48 space-y-2 overflow-auto p-3">
        <strong>Node library</strong>
        <p className="text-[10px] opacity-60">Drag or click to add</p>
        <input className={inputClass} type="search" placeholder="Search nodes" aria-label="Search nodes" value={query} onChange={e=>search(e.target.value)}/>
        {Object.keys(labels).slice(1).filter(k=>!(source==='work'&&k==='task')&&!(library.root===false&&['run_workflow','send_event'].includes(k))
          &&`${k} ${labels[k]} ${{wait:'delay',foreach:'loop',condition:'branch',sla:'reminder breach escalation',notify:'notification'}[k]||''}`.toLowerCase().includes(query.trim().toLowerCase())).map(k=><button key={k} className="flex w-full items-center gap-2 rounded-xl p-1 text-left hover:bg-indigo-500/10" draggable onDragStart={e=>e.dataTransfer.setData('application/workflow',k)} onClick={()=>add(k)}>{symbol(k)}{labels[k]}</button>)}
        <label>Connection<select className={selectClass} value={g.account} onChange={e=>update({...g,account:e.target.value})}><option value="">CRM only</option>{accounts.map(a=><option key={a}>{a}</option>)}</select></label>
      </aside>}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-input)]">
        <div ref={setCanvas} className="relative min-h-0 flex-1" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const kind=e.dataTransfer.getData('application/workflow'),at=flow.current?.screenToFlowPosition({x:e.clientX,y:e.clientY}),entry=visual&&findEntry(shelf,kind);if(entry&&at)pick(entry,at);else if(kind)add(kind,at);}}>
          {visual&&<WorkflowCanvasTools flow={flow} canEdit={canEdit} busy={busy} testing={live.running} panelOpen={panel.state.open} act={action=>editor.perform(action)} onTest={()=>void run(()=>simulateRun())}/>}
          <ReactFlow key={draft.id||'draft'} nodeTypes={nodeTypes} edgeTypes={visual?edgeTypes:undefined} nodes={nodes} edges={edges} fitView fitViewOptions={visual?FIT:undefined} minZoom={ZOOM.min} maxZoom={ZOOM.max} deleteKeyCode={null}
            nodesDraggable={canEdit} nodesConnectable={canEdit} onInit={instance=>{flow.current=instance;}} nodeDragThreshold={3} onNodesChange={onNodesChange} onEdgesChange={change}
            onNodeContextMenu={visual?(e,node)=>rightClick(e,'node',node.id):undefined} onSelectionContextMenu={visual?e=>rightClick(e,'node'):undefined}
            onEdgeContextMenu={visual?(e,edge)=>rightClick(e,'edge',edge.id):undefined} onPaneContextMenu={visual?e=>rightClick(e,'pane'):undefined}
            onNodeClick={visual?(e,node)=>tileClick(e.target,node.id):undefined} onPaneClick={visual?closeLibrary:undefined}
            onNodeDoubleClick={(e,node)=>{if(!(e.target instanceof Element&&e.target.closest('button')))openEditor(node.id);}} multiSelectionKeyCode={['Shift','Control','Meta']} selectionKeyCode={null}
            onConnect={c=>{const port=c.sourceHandle||'next';if(g.edges.some(e=>e.from===c.source&&e.port===port&&e.to!==c.target)&&!window.confirm('Replace the existing connection from this output?'))return;update({...g,edges:[...g.edges.filter(e=>e.from!==c.source||e.port!==port),{from:c.source,to:c.target,port}]});}}
            onEdgeDoubleClick={(_,edge)=>update({...g,edges:g.edges.filter(e=>edgeId(e)!==edge.id)})}>
            <Background gap={21}/>{!visual&&<Controls showInteractive={false}/>}<MiniMap pannable zoomable style={visual?{width:130,height:80}:undefined}/>
          </ReactFlow>
        </div>
        {visual&&<WorkflowRunConsole panel={panel} json={json} setJson={value=>{fixture(value);clear();}} record={record} choose={next=>{choose(next);clear();}} source={source} busy={busy} run={live} sandbox={library.sandbox}
          onSimulate={()=>void run(()=>simulateRun())}
          cases={cases} caseName={caseName} setCaseName={caseTitle} onSaveCase={()=>void run(saveCase)} onRemoveCase={name=>void run(()=>removeCase(name))}
          onLoadCase={loadCase} onSelectTrace={target=>editor.select([target])} onOpenNode={openEditor} />}
      </div>
      {!visual&&<aside className={`${chosen?"w-[760px] max-w-[68vw]":"w-[340px]"} space-y-4 overflow-auto border-l border-[var(--border-card)] p-4`}>
        {testing?<><strong>Testing playground</strong><p>Simulated time · no sends or CRM writes. {!record&&<>Use changes with a wait node ID to change fields after that delay. Child workflows use outputs.{'<nodeId>'}. Sandbox AI uses ai.{'<nodeId>'}.</>}</p>
          {record?<p>CRM · {record.label||record.id} <button className="text-indigo-500" onClick={()=>{choose(undefined);clear();}}>Use test JSON</button></p>:
            <textarea aria-label="Test JSON" rows={16} className={`${textareaClass} font-mono`} value={json} onChange={e=>{fixture(e.target.value);clear();}}/>}
          <Button size="sm" disabled={busy} onClick={()=>void run(()=>simulateRun())}>{record?'Simulate CRM record':'Simulate JSON'}</Button>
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
          {chosen?<WorkflowMapping key={chosen.id} id={draft.id} allowRecords={library.root!==false} graph={g} node={chosen.id} source={source} keys={sourceFields(library,g.nodes.find(n=>n.kind==='trigger'))} json={json} record={record} choose={r=>{choose(r);clear();}} onPin={pinOutput}>
            <fieldset disabled={!canEdit} className="min-w-0"><Inspector n={chosen} patch={patch} account={g.account} library={library} source={source} nodes={g.nodes}/></fieldset>
          </WorkflowMapping>:<p>{connections?(selection.length===1?'Connection selected':`${selection.length} selected · Start is protected`):selection.length?`${selection.length} nodes selected · Start is protected`:'Select a node to configure it.'}</p>}
          {canEdit&&(canCopy||connections>0)&&<div className="flex gap-3">{canCopy&&<button onClick={()=>editor.edit(true)}><Plus size={13} className="inline"/> Duplicate</button>}<button className="text-rose-500" onClick={()=>editor.edit(false)}>Remove {chosen?'node':'selection'}</button></div>}
        </>}
      </aside>}
      {visual&&libraryOpen&&canEdit&&<WorkflowNodePanel shelf={shelf} trail={fresh?[triggerShelf(library)]:undefined} pick={entry=>pick(entry)} close={closeLibrary}
        hint={insertTarget?'The step goes on the connection you chose':spot?`The step goes after “${stepName(g.nodes.find(n=>n.id===spot.from)||g.nodes[0])}”`:undefined}/>}
      {visual&&tab==='runs'&&<WorkflowRuns id={draft.id}/>}
      {visual&&editing&&g.nodes.some(n=>n.id===editing)&&<WorkflowNodeEditor key={editing} id={draft.id} graph={g} node={g.nodes.find(n=>n.id===editing)!} source={source} library={library} json={json} record={record} choose={r=>{choose(r);clear();}} allowRecords={library.root!==false} canEdit={canEdit}
        starting={{id:draft.id,owner:library.root!==false,sandbox:library.sandbox,test:testAnswers}}
        storedTest={nodeTests[editing]} connection={canEdit?{accounts,change:account=>update({...g,account})}:undefined} onTest={next=>setNodeTests(old=>{const copy={...old};if(next)copy[editing]=next;else delete copy[editing];return copy;})}
        onPatch={p=>update({...g,nodes:g.nodes.map(n=>n.id===editing?{...n,...p}:n)})} onClose={()=>setEditing(undefined)} onPin={pinOutput} onUnpin={unpinOutput} />}
    </div>
    {visual&&menu&&<WorkflowCanvasMenu target={menu} entries={entries} close={closeMenu}
      title={menu.kind!=='node'?undefined:only?stepName(only):`${picked.length} steps selected`} icon={menu.kind==='node'&&only?glyph(stepIcon(only)):undefined}
      state={menu.kind==='node'&&only?stepState(only,runs[only.id],pinned.includes(only.id)):undefined}
      act={id=>editor.perform(id,flow.current?.screenToFlowPosition({x:menu.x,y:menu.y}))}/>}
    {!visual&&<footer className="border-t border-[var(--border-card)] p-2 text-center opacity-70">Shift + click to select · Ctrl/⌘ C/V/X copy, paste, cut · Ctrl/⌘ D duplicate · Ctrl/⌘ S save draft · Ctrl/⌘ F find · Delete remove · Ctrl/⌘ Z undo · Double-click a line to remove · Times in IST</footer>}
  </Modal>;
}
