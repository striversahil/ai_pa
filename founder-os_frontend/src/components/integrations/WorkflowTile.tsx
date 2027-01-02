"use client";
import { memo,useEffect,useRef,useState,type ReactNode } from 'react';
import { Handle,Position } from '@xyflow/react';
import { Clock3,GitBranch,Zap,Mail,MessageCircle,Megaphone,Bell,SquareCheck,StickyNote,Octagon,Hand,
  Sparkles,Repeat,Hourglass,Database,Pencil,Workflow as WorkflowIcon,Braces,Merge,AlarmClock,ListFilter,
  CheckCircle2,XCircle,MinusCircle,Power,Loader2,MoreHorizontal,Pin,X } from 'lucide-react';
import { labels,ports,type Step } from '@/integrations/workflows';
import type { NodeRun,NodeTone } from '@/integrations/workflow-run';
import type { TileData } from '@/integrations/useCanvasNodes';

const icons:Record<string,typeof Zap>={trigger:Zap,wait:Clock3,wait_event:Hourglass,condition:GitBranch,filter:ListFilter,foreach:Repeat,search:Database,update:Pencil,set_output:Braces,run_workflow:WorkflowIcon,ai:Sparkles,email:Mail,campaign:Megaphone,whatsapp:MessageCircle,task:SquareCheck,notify:Bell,note:StickyNote,approval:Hand,stop:Octagon};
export function symbol(kind:string) {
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
// `!`: globals.css sets an unlayered border colour on every element.
const tones:Record<NodeTone,{box:string;badge:string;icon:ReactNode;label:string}>={
  running:{box:'border-indigo-500! shadow-md',badge:'text-indigo-500',icon:<Loader2 size={15} className="animate-spin"/>,label:'Running'},
  success:{box:'border-green-600! bg-green-500/10',badge:'text-green-600',icon:<CheckCircle2 size={15}/>,label:'Succeeded'},
  failed:{box:'border-rose-500! bg-rose-500/10',badge:'text-rose-500',icon:<XCircle size={15}/>,label:'Failed · show error'},
  waiting:{box:'border-amber-500! bg-amber-500/10',badge:'text-amber-500',icon:<Clock3 size={15}/>,label:'Waiting'},
  skipped:{box:'border-dashed border-slate-400/50',badge:'text-slate-400',icon:<MinusCircle size={15}/>,label:'Skipped'},
};
const tool='rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] p-1.5 text-indigo-500 shadow-sm transition hover:bg-indigo-500 hover:text-white';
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
  return <input ref={input} aria-label="Step name" maxLength={80} defaultValue={value} className="nodrag nopan mt-1.5 w-[182px] rounded-md border border-indigo-500! bg-[var(--bg-card)] px-2 py-0.5 text-center text-[11px] outline-none"
    onBlur={e=>end(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')end(e.currentTarget.value);}}/>;
}
function TileView({data}:{data:TileData}) {
  const n:Step=data.step,{run,actions}=data,failed=run?.status==='failed';
  const [opened,open]=useState(false);
  if(data.visual) {
    const box=run?tones[run.status].box:n.disabled?'border-dashed border-slate-400/50':'border-[var(--border-card)]';
    const ring=data.active?'ring-2 ring-indigo-500':'';
    return <div className={`group relative flex w-[196px] flex-col items-center ${n.disabled?'opacity-65':''}`}>
      <div className="relative w-[182px] rounded-2xl bg-[var(--bg-card)]">
      <div data-run={run?.status} onClick={failed?()=>open(!opened):undefined} className={`relative rounded-2xl border-2 p-3 shadow-sm transition-colors ${box} ${ring} ${n.kind==='note'?'bg-amber-100 text-slate-800':''}`}>
        {!['trigger','note'].includes(n.kind)&&<Handle type="target" position={Position.Left} style={{height:12,width:12,background:'var(--text-tertiary)'}}/>}
        {run&&<StatusBadge run={run} open={opened}/>}
        <div className="flex items-center gap-2">{symbol(n.kind)}<div className="min-w-0 flex-1"><div className="text-[9px] uppercase tracking-wider opacity-60">{labels[n.kind]}</div><div className="truncate text-[10px] opacity-70">{tileText(n)}</div></div></div>
        {actions&&<div className="nodrag absolute -right-2 -top-3 flex gap-1 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100" onClick={e=>e.stopPropagation()}>
          <button type="button" aria-label={`Edit ${n.label||n.kind}`} title="Open node editor" className={tool} onClick={()=>actions.onEdit(n.id)}><Pencil size={12}/></button>
          <button type="button" aria-label={`More actions for ${n.label||n.kind}`} aria-haspopup="menu" title="More actions" className={tool} onClick={e=>{const box=e.currentTarget.getBoundingClientRect();actions.onMenu(n.id,{x:box.left,y:box.bottom+4});}}><MoreHorizontal size={12}/></button>
        </div>}
        {data.pinned&&<span role="img" aria-label="Output pinned" title="Output pinned for tests" className="absolute -bottom-2 -left-2 rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] p-1 leading-none text-violet-500 shadow-sm"><Pin size={12}/></span>}
        {!!n.disabled&&!run&&<span className="absolute -bottom-2 -right-2 rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] p-0.5 leading-none text-slate-400"><Power size={14}/></span>}
        {ports(n.kind).map((k,i,list)=>{const bad=['no','error','timeout'].includes(k);
          return <Handle title={k} key={k} id={k} type="source" position={Position.Right} style={{top:`${(i+.5)/list.length*100}%`,height:12,width:12,background:bad?'#e56e58':k==='done'?'#d99a1e':'#089e91'}}/>;})}
      </div>
      </div>
      {data.renaming&&actions?<RenameField value={n.label||labels[n.kind]} done={label=>actions.onRename(n.id,label)}/>
        :<span className="mt-1.5 max-w-[192px] truncate rounded-md bg-[var(--bg-card)] px-2 py-0.5 text-center text-[11px] font-medium shadow-sm">{n.label||labels[n.kind]}</span>}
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
