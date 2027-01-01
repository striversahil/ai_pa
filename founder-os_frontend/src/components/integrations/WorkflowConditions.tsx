import type { Rule } from '@/integrations/workflows';
import { inputClass as input,selectClass as select } from './gateway-ui';

export type Patch=(p:Record<string,unknown>)=>void;
const options=(items:string[])=>items.map(k=><option key={k} value={k}>{k}</option>);

export function Conditions({group,patch,fields,ops,depth=0}:{group:Rule;patch:Patch;fields:string[];ops:string[];depth?:number}) {
  const rows=group.rules||[];
  const blank={field:fields[0]||'',op:'present'};
  return <div className="space-y-2 rounded-xl bg-[var(--bg-input)] p-2">
    <select aria-label="Group logic" className={select} value={group.join||'all'} onChange={e=>patch({join:e.target.value})}><option value="all">Match all · AND</option><option value="any">Match any · OR</option></select>
    {rows.map((r,i)=>{
      const edit:Patch=p=>patch({rules:rows.map((row,index)=>index===i?{...row,...p}:row)});
      return <div key={i} className="space-y-1 border-l-2 border-indigo-400 pl-2">
        {r.rules?<Conditions group={r} patch={edit} fields={fields} ops={ops} depth={depth+1}/>:<>
          <select aria-label="Field" className={select} value={r.field} onChange={e=>edit({field:e.target.value})}>{options(fields)}</select>
          <select aria-label="Comparison" className={select} value={r.op} onChange={e=>edit({op:e.target.value})}>{options(ops)}</select>
          {!['empty','present'].includes(r.op||'')&&<input aria-label="Value" placeholder="Value" className={input} value={r.value||''} onChange={e=>edit({value:e.target.value})}/>}
        </>}
        <button className="text-[10px] text-rose-500" onClick={()=>patch({rules:rows.filter((_,index)=>index!==i)})}>Remove</button>
      </div>;
    })}
    <div className="flex gap-3 font-semibold text-indigo-500"><button onClick={()=>patch({rules:[...rows,blank]})}>+ Condition</button>
      {depth<3&&<button onClick={()=>patch({rules:[...rows,{rules:[blank]}]})}>+ Group</button>}</div>
  </div>;
}
