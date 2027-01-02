"use client";
import { memo,useEffect,useRef,useState,type ReactNode } from 'react';
import { Handle,Position } from '@xyflow/react';
import { Clock3,GitBranch,Zap,Mail,MessageCircle,Megaphone,Bell,SquareCheck,StickyNote,Octagon,Hand,
  Sparkles,Repeat,Hourglass,Database,Pencil,Workflow as WorkflowIcon,Braces,Merge,AlarmClock,ListFilter,
  CheckCircle2,XCircle,MinusCircle,Power,Loader2,MoreHorizontal,Pin,Play,Plus,Send,Trash2,X } from 'lucide-react';
import { labels,ports,type Step } from '@/integrations/workflows';
import { triggerText,triggerTitle } from '@/integrations/workflow-triggers';
import { glyph,stepIcon } from './WorkflowGlyph';
import type { NodeRun,NodeTone } from '@/integrations/workflow-run';
import type { TileData } from '@/integrations/useCanvasNodes';

const icons:Record<string,typeof Zap>={trigger:Zap,wait:Clock3,wait_event:Hourglass,condition:GitBranch,filter:ListFilter,foreach:Repeat,search:Database,update:Pencil,set_output:Braces,run_workflow:WorkflowIcon,send_event:Send,ai:Sparkles,email:Mail,campaign:Megaphone,whatsapp:MessageCircle,task:SquareCheck,notify:Bell,note:StickyNote,approval:Hand,stop:Octagon};
export function symbol(kind:string) {
  const Icon=kind==='merge'?Merge:kind==='sla'?AlarmClock:icons[kind]||Zap;
  const bg=kind==='trigger'?'bg-indigo-600':kind==='condition'?'bg-violet-600':['wait','wait_event','approval','note','foreach'].includes(kind)?'bg-amber-500':kind==='ai'?'bg-violet-600':kind==='stop'?'bg-slate-500':'bg-teal-600';
  return <span className={`inline-flex shrink-0 rounded-lg p-2 text-white ${bg}`}><Icon size={15}/></span>;
}
export const stepName=(n:Step)=>n.label||(n.kind==='trigger'?triggerTitle(n):labels[n.kind]);
function tileText(n:Step) {
  if(n.kind==='trigger') return triggerText(n);
  if(n.kind==='condition') return n.rules?.map(r=>r.rules?'Group':[r.field,r.op,r.value].join(' ')).join(n.join==='any'?' OR ':' AND ');
  if(n.kind==='filter') return `${n.items||'records'} · ${(n.rules||[]).length} condition(s)`;
  if(n.kind==='wait') return `${n.amount} ${n.unit} ${n.time||''}`;
  if(n.kind==='wait_event') return n.rules?.map(r=>[r.field,r.op,r.value].filter(Boolean).join(' ')).join(' AND ')||'condition';
  if(n.kind==='foreach') return `${n.items||'records'} each`;
  if(n.kind==='search') return `${n.source||'customer'} filter`;
  if(n.kind==='update') return `${n.target||''} ${Object.keys(n.fields||{}).join(', ')}`;
  if(n.kind==='ai') return n.operation||'ai';
  if(n.kind==='run_workflow') return n.workflowId||'choose workflow';
  if(n.kind==='send_event') return String(n.eventName||'name the event');
  if(n.kind==='set_output') return `${(n.outputs||[]).length} value(s)`;
  if(n.kind==='approval') return n.body||'approval';
  return n.template?.name||n.subject||n.body||n.purpose||labels[n.kind];
}
// `!`: globals.css sets an unlayered border colour on every element.
const tones:Record<NodeTone,{box:string;badge:string;icon:ReactNode;label:string}>={
  running:{box:'border-indigo-500! shadow-md',badge:'text-indigo-500',icon:<Loader2 size={15} className="animate-spin"/>,label:'Running'},
  success:{box:'border-green-600! bg-green-500/10',badge:'text-green-600',icon:<CheckCircle2 size={15}/>,label:'Succeeded'},
  failed:{box:'border-rose-500! bg-rose-500/10',badge:'text-rose-500',icon:<XCircle size={15}/>,label:'Failed · show error'},
  waiting:{box:'border-amber-500! bg-amber-500/10',badge:'text-amber-500',icon:<Clock3 size={15}/>,label:'Waiting'},
  skipped:{box:'border-dashed border-slate-400/50',badge:'text-slate-400',icon:<MinusCircle size={15}/>,label:'Skipped'},
};
const tool='nodrag rounded p-1.5 text-[var(--text-secondary)] transition hover:bg-indigo-500/10 hover:text-indigo-500';
const dot={height:14,width:14,background:'var(--bg-card)',border:'2px solid #94a3b8'};
/** Sits on the top edge of a step: spinner while it runs, then its result. */
function StatusBadge({run,open}:{run:NodeRun;open:boolean}) {
  const tone=tones[run.status];
  const look=`absolute -top-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] p-1 leading-none shadow-sm ${tone.badge}`;
  if(run.status!=='failed') return <span role="img" aria-label={tone.label} title={tone.label} className={look}>{tone.icon}</span>;
  return <button type="button" aria-label={tone.label} aria-expanded={open} title={tone.label} className={`nodrag ${look} hover:bg-rose-500 hover:text-white`}>{tone.icon}</button>; // the click bubbles to the tile, which toggles the error
}
/** Rename on the canvas: Enter or clicking away saves, Esc keeps the old name. */
function RenameField({value,done}:{value:string;done:(label:string|null)=>void}) {
  const input=useRef<HTMLInputElement>(null),ended=useRef(false);
  const end=(label:string|null)=>{if(ended.current)return;ended.current=true;done(label);};
  useEffect(()=>{
    input.current?.focus();input.current?.select();
    // The builder swallows Esc before React sees it, so listen at the window.
    const onKey=(e:globalThis.KeyboardEvent)=>{if(e.key!=='Escape')return;e.preventDefault();e.stopImmediatePropagation();end(null);};
    window.addEventListener('keydown',onKey,true);
    return ()=>window.removeEventListener('keydown',onKey,true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per rename
  },[]);
  return <input ref={input} aria-label="Step name" maxLength={80} defaultValue={value} className="nodrag nopan mt-1.5 w-[170px] rounded-md border border-indigo-500! bg-[var(--bg-card)] px-2 py-0.5 text-center text-[11px] outline-none"
    onBlur={e=>end(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')end(e.currentTarget.value);}}/>;
}
function TileView({data}:{data:TileData}) {
  const n:Step=data.step,{run,actions}=data,failed=run?.status==='failed';
  const [opened,open]=useState(false);
  if(data.visual&&n.kind==='note') return <div className={`group relative w-[190px] rounded-lg bg-amber-100 p-3 text-slate-800 shadow-sm ${data.active?'ring-2 ring-indigo-500':''}`}>
    {data.renaming&&actions?<RenameField value={n.label||labels[n.kind]} done={label=>actions.onRename(n.id,label)}/>:<strong className="block truncate text-xs">{n.label||labels[n.kind]}</strong>}
    <p className="mt-1 whitespace-pre-wrap break-words text-[11px]">{n.body||'Double-click to write a note'}</p>
  </div>;
  if(data.visual) {
    const box=run?tones[run.status].box:n.disabled?'border-dashed border-slate-400/50':'border-[var(--border-card)]';
    const start=n.kind==='trigger',name=stepName(n),list=ports(n.kind),at=(i:number)=>`${(i+.5)/list.length*100}%`;
    // Buttons carry data-act / data-port; the builder handles them, so a tile never holds an old workflow.
    return <div className={`group relative flex w-[170px] flex-col items-center ${n.disabled?'opacity-65':''}`}>
      {actions&&<div className="absolute -top-9 z-10 flex rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] opacity-0 shadow-sm transition focus-within:opacity-100 group-hover:opacity-100">
        <button type="button" data-act="test" aria-label={`Test ${name}`} title="Test step" className={tool}><Play size={13}/></button>
        {!start&&<button type="button" data-act="toggle" aria-label={`${n.disabled?'Activate':'Deactivate'} ${name}`} title={n.disabled?'Activate':'Deactivate'} className={tool}><Power size={13}/></button>}
        {!start&&<button type="button" data-act="delete" aria-label={`Delete ${name}`} title="Delete" className={tool}><Trash2 size={13}/></button>}
        <button type="button" aria-label={`More actions for ${name}`} aria-haspopup="menu" title="More actions" className={tool} onClick={e=>{const at=e.currentTarget.getBoundingClientRect();actions.onMenu(n.id,{x:at.left,y:at.bottom+4});}}><MoreHorizontal size={13}/></button>
      </div>}
      {start&&<Zap size={16} aria-hidden className="absolute left-3 top-[38px] fill-orange-500 text-orange-500"/>}
      <div className={`relative size-[92px] bg-[var(--bg-card)] ${start?'rounded-l-[40px] rounded-r-xl':'rounded-xl'}`}>
        <div data-run={run?.status} onClick={failed?()=>open(!opened):undefined} className={`relative flex size-full items-center justify-center border-2 shadow-sm transition-colors ${start?'rounded-l-[40px] rounded-r-xl':'rounded-xl'} ${box} ${data.active?'ring-4 ring-indigo-500/40':''}`}>
          {!start&&<Handle type="target" position={Position.Left} style={dot}/>}
          {run&&<StatusBadge run={run} open={opened}/>}
          {glyph(stepIcon(n),38)}
          {data.pinned&&<span role="img" aria-label="Output pinned" title="Output pinned for tests" className="absolute bottom-1 right-1 text-violet-500"><Pin size={13}/></span>}
          {!!n.disabled&&!run&&<span className="absolute bottom-1 left-1 text-slate-400"><Power size={13}/></span>}
          {list.map((k,i)=><Handle title={k} key={k} id={k} type="source" position={Position.Right} style={{...dot,top:at(i),...(['error','no','timeout'].includes(k)?{borderColor:'#e56e58'}:{})}}/>)}
        </div>
        {(data.open||'').split(',').filter(Boolean).map(k=><div key={k} className="absolute left-full flex -translate-y-1/2 items-center pl-2" style={{top:at(list.indexOf(k))}}>
          <span aria-hidden className={`h-0.5 bg-slate-400/70 ${list.length>1?'w-4':'w-9'}`}/>{list.length>1&&<span className="px-1 text-[9px] opacity-70">{k}</span>}
          <button type="button" data-port={k} aria-label={`Add a step after ${name}${list.length>1?` (${k})`:''}`} title="Add a step" className="nodrag flex size-5 items-center justify-center rounded border border-[var(--border-card)] bg-[var(--bg-card)] hover:text-indigo-500"><Plus size={12}/></button>
        </div>)}
      </div>
      {data.renaming&&actions?<RenameField value={name} done={label=>actions.onRename(n.id,label)}/>
        :<strong className="mt-1.5 line-clamp-2 max-w-full text-center text-[12px] leading-tight">{name}</strong>}
      <span className="max-w-full truncate text-[10px] opacity-60">{tileText(n)}</span>
      {failed&&opened&&<div role="alert" className="nodrag nopan nowheel absolute top-full z-20 mt-1 w-64 cursor-text select-text rounded-xl border border-rose-500/60! bg-[var(--bg-card)] p-3 text-left text-[11px] shadow-xl">
        <div className="mb-1 flex items-center justify-between font-semibold text-rose-500">This step failed<button type="button" aria-label="Close error" onClick={()=>open(false)}><X size={13}/></button></div>
        <p className="max-h-32 overflow-auto break-words text-[var(--text-primary)]">{run?.message||'No error message was returned.'}</p>
        {actions&&<button type="button" className="mt-2 font-medium text-indigo-500" onClick={()=>actions.onEdit(n.id)}>Open step settings</button>}
      </div>}
    </div>;
  }
  return <div className={`group w-[205px] rounded-2xl border border-[var(--border-card)] p-3 shadow-sm ${n.kind==='note'?'bg-amber-100 text-slate-800':'bg-[var(--bg-card)]'} ${data.active?'ring-2 ring-indigo-500':data.hit?'ring-2 ring-teal-500':''}`}>
    {!['trigger','note'].includes(n.kind)&&<Handle type="target" position={Position.Left}/>}
    <div className="flex items-center gap-2">{symbol(n.kind)}<div className="min-w-0"><div className="text-[9px] uppercase tracking-wider opacity-60">{labels[n.kind]}</div><strong className="block truncate text-xs">{n.label||tileText(n)}</strong></div></div>
    {n.label&&<p className="mt-1 truncate text-[10px] opacity-70">{tileText(n)}</p>}
    {ports(n.kind).map((k,i,list)=>{const fail=['no','error','timeout'].includes(k);
      return <Handle title={k} key={k} id={k} type="source" position={Position.Right} style={{top:`${(i+.5)/list.length*100}%`,height:11,width:11,background:fail?'#e56e58':k==='done'?'#d99a1e':'#089e91'}}/>;})}
  </div>;
}
/** Dragging one step must not redraw the others, so only new data redraws a tile. */
export const Tile=memo(TileView,(a,b)=>a.data===b.data);
