"use client";
import { Handle,Position } from '@xyflow/react';
import { Clock3,GitBranch,Zap,Mail,MessageCircle,Megaphone,Bell,SquareCheck,StickyNote,Octagon,Hand,
  Sparkles,Repeat,Hourglass,Database,Pencil,Workflow as WorkflowIcon,Braces,Merge,AlarmClock,ListFilter,
  CheckCircle2,XCircle,MinusCircle,Power } from 'lucide-react';
import { labels,ports,type Step,type Trace } from '@/integrations/workflows';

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
type TileData={step:Step;active:boolean;hit:boolean;visual?:boolean;traceInfo?:Trace;onEdit?:()=>void};
const nodeStatus=(n:Step,data:TileData)=>({
  tone:data.traceInfo?(data.traceInfo.port==='error'||['error','held','uncertain'].includes(String(data.traceInfo.outcome||''))?'failed':data.traceInfo.outcome==='skipped'?'skipped':['waiting','approval','paused'].includes(String(data.traceInfo.outcome||''))||data.traceInfo.kind==='wait'?'waiting':'success'):n.disabled?'disabled':'idle',
  icon:data.traceInfo?(data.traceInfo.port==='error'||['error','held','uncertain'].includes(String(data.traceInfo.outcome||''))?<XCircle size={16}/>:data.traceInfo.outcome==='skipped'?<MinusCircle size={16}/>:['waiting','approval','paused'].includes(String(data.traceInfo.outcome||''))||data.traceInfo.kind==='wait'?<Clock3 size={16}/>:<CheckCircle2 size={16}/>):n.disabled?<Power size={14}/>:null,
  ring:data.active?'ring-2 ring-indigo-500':data.hit?'ring-2 ring-teal-500':'',
});
export function Tile({data}:{data:TileData}) {
  const n:Step=data.step;
  const status=nodeStatus(n,data);
  if(data.visual) {
    const statusColor=status.tone==='failed'?'text-rose-500':status.tone==='success'?'text-teal-500':status.tone==='waiting'?'text-amber-500':'text-slate-400';
    const border=status.tone==='failed'?'border-rose-500/60':status.tone==='success'?'border-teal-500/60':status.tone==='waiting'?'border-amber-500/60':status.tone==='skipped'||status.tone==='disabled'?'border-dashed border-slate-400/50':'border-[var(--border-card)]';
    return <div className={`group flex w-[196px] flex-col items-center ${n.disabled?'opacity-65':''}`}>
      <div className={`relative w-[182px] rounded-2xl border-2 bg-[var(--bg-card)] p-3 shadow-sm transition ${border} ${status.ring} ${n.kind==='note'?'bg-amber-100 text-slate-800':''}`}>
        {!['trigger','note'].includes(n.kind)&&<Handle type="target" position={Position.Left} style={{height:12,width:12,background:'var(--text-tertiary)'}}/>}
        <div className="flex items-center gap-2">{symbol(n.kind)}<div className="min-w-0 flex-1"><div className="text-[9px] uppercase tracking-wider opacity-60">{labels[n.kind]}</div><div className="truncate text-[10px] opacity-70">{tileText(n)}</div></div></div>
        {data.onEdit&&<button type="button" aria-label={`Edit ${n.label||n.kind}`} title="Open node editor" className="absolute -right-2 -top-2 rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] p-1.5 text-indigo-500 opacity-0 shadow-sm transition hover:bg-indigo-500 hover:text-white focus:opacity-100 group-hover:opacity-100" onMouseDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();data.onEdit?.();}}><Pencil size={12}/></button>}
        {status.icon&&<span className={`absolute -bottom-2 -right-2 rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] p-0.5 leading-none ${statusColor}`}>{status.icon}</span>}
        {ports(n.kind).map((k,i,list)=>{const fail=['no','error','timeout'].includes(k);
          return <Handle title={k} key={k} id={k} type="source" position={Position.Right} style={{top:`${(i+.5)/list.length*100}%`,height:12,width:12,background:fail?'#e56e58':k==='done'?'#d99a1e':'#089e91'}}/>;})}
      </div>
      <span className="mt-1.5 max-w-[192px] truncate rounded-md bg-[var(--bg-card)] px-2 py-0.5 text-center text-[11px] font-medium shadow-sm">{n.label||labels[n.kind]}</span>
    </div>;
  }
  return <div className={`group w-[205px] rounded-2xl border border-[var(--border-card)] p-3 shadow-sm ${n.kind==='note'?'bg-amber-100 text-slate-800':'bg-[var(--bg-card)]'} ${data.active?'ring-2 ring-indigo-500':data.hit?'ring-2 ring-teal-500':''}`}>
    {!['trigger','note'].includes(n.kind)&&<Handle type="target" position={Position.Left}/>}
    <div className="flex items-center gap-2">{symbol(n.kind)}<div className="min-w-0"><div className="text-[9px] uppercase tracking-wider opacity-60">{labels[n.kind]}</div><strong className="block truncate text-xs">{n.label||tileText(n)}</strong></div>{data.onEdit&&<button type="button" aria-label={`Edit ${n.label||n.kind}`} title="Open node editor" className="ml-auto rounded p-1 text-indigo-500 opacity-0 hover:bg-indigo-500/10 focus:opacity-100 group-hover:opacity-100" onMouseDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();data.onEdit?.();}}><Pencil size={13}/></button>}</div>
    {n.label&&<p className="mt-1 truncate text-[10px] opacity-70">{tileText(n)}</p>}
    {ports(n.kind).map((k,i,list)=>{const fail=['no','error','timeout'].includes(k);
      return <Handle title={k} key={k} id={k} type="source" position={Position.Right} style={{top:`${(i+.5)/list.length*100}%`,height:11,width:11,background:fail?'#e56e58':k==='done'?'#d99a1e':'#089e91'}}/>;})}
  </div>;
}
