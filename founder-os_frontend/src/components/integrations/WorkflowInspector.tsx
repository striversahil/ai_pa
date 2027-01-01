import { useCallback } from 'react';
import { useLiveQuery } from '@/hooks/useLiveData';
import { getCatalog } from '@/integrations/messaging';
import { labels,type Library,type Step,type Rule } from '@/integrations/workflows';
import { inputClass as input,selectClass as select,textareaClass } from './gateway-ui';

type Patch=(p:Record<string,unknown>)=>void;
const options=(items:string[])=>items.map(k=><option key={k} value={k}>{k}</option>);
function Conditions({group,patch,fields,ops,depth=0}:{group:Rule;patch:Patch;fields:string[];ops:string[];depth?:number}) {
  const rows=group.rules||[];
  const blank={field:fields[0],op:'present'};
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
        <button className="text-[10px] text-rose-500" onClick={()=>patch({rules:rows.filter((_,index)=>i!==index)})}>Remove</button>
      </div>;
    })}
    <div className="flex gap-3 font-semibold text-indigo-500"><button onClick={()=>patch({rules:[...rows,blank]})}>+ Condition</button>
      {depth<3&&<button onClick={()=>patch({rules:[...rows,{rules:[blank]}]})}>+ Group</button>}</div>
  </div>;
}

function TemplateFields({account,n,patch,fields,sandbox}:{account:string;n:Step;patch:Patch;fields:string[];sandbox:boolean}) {
  const query=useLiveQuery(useCallback(()=>account&&!sandbox?getCatalog(account):Promise.resolve(null),[account,sandbox]),{events:[],deps:[account,sandbox]});
  const templates=query.data?.templates.filter(t=>t.status==='APPROVED')||[];
  const tpl=templates.find(t=>t.id===n.templateId)||n.template;
  return <>
    {sandbox?<label>Simulated template text<textarea className={textareaClass} placeholder="Hello {{client}}" value={n.body||''} onChange={e=>patch({body:e.target.value})}/></label>:
      <label>Approved template<select className={select} value={n.templateId||''} onChange={e=>patch({templateId:e.target.value,template:templates.find(t=>t.id===e.target.value),mapping:{}})}>
        <option value="">{!account?'Select a connection':query.loading?'Loading…':'Select template'}</option>{templates.map(t=><option key={t.id} value={t.id}>{t.name} · {t.language}</option>)}
      </select></label>}
    {!!query.error&&<p role="alert">{String(query.error)}</p>}
    {tpl&&<div className="rounded-lg bg-emerald-500/10 p-3 whitespace-pre-line">{tpl.header_type==='DOCUMENT'&&'PDF · '}{tpl.body_text}</div>}
    {tpl?.variables?.map((key:string)=>{
      const val=n.mapping?.[key]||'';
      const set=(value:string)=>patch({mapping:{...n.mapping,[key]:value}});
      return <label key={key}>{`{{${key}}}`}<select className={select} value={val.startsWith('fixed:')?'fixed:':val} onChange={e=>set(e.target.value)}><option value="">Map field</option>{options(fields)}<option value="fixed:">Fixed text</option></select>
        {val.startsWith('fixed:')&&<input className={input} value={val.slice(6)} onChange={e=>set('fixed:'+e.target.value)}/>}</label>;
    })}
  </>;
}

export function Inspector({n,patch,source,library,account}:{n:Step;patch:Patch;source:string;library:Library;account:string}) {
  const fields=library.fields[source]||[];
  const edit=(key:string,value:unknown)=>patch({[key]:value});
  const text=(key:string,name:string,type='text')=><label>{name}<input className={input} type={type} value={String(n[key]??'')} onChange={e=>edit(key,type==='number'?Number(e.target.value):e.target.value)}/></label>;
  const choose=(key:string,name:string,items:string[])=><label>{name}<select className={select} value={String(n[key]||'')} onChange={e=>edit(key,e.target.value)}>{options(items)}</select></label>;
  const toggle=(key:string,name:string)=><label><input type="checkbox" checked={!!n[key]} onChange={e=>edit(key,e.target.checked)}/> {name}</label>;
  return <section className="space-y-3 text-xs [&_label]:block [&_label]:space-y-1">
    <strong className="text-base">{labels[n.kind]}</strong>
    {text('label','Node name')}
    {n.kind==='trigger'&&<>
      <label>CRM source<select className={select} value={source} onChange={e=>patch({source:e.target.value,rules:[],mode:e.target.value==='payments'?'schedule':'created',field:'id'})}>{options(Object.keys(library.fields))}</select></label>
      {choose('mode','Start when',source==='payments'?['schedule','manual']:['created','updated','changed','schedule','manual'])}
      {n.mode==='changed'&&choose('field','Field changes',fields.filter(f=>!f.includes('.')&&!['replied','slot','weekday'].includes(f)))}
      {n.mode==='changed'&&toggle('includeCreated','Include newly created records')}
      {n.mode==='schedule'&&<>{text('times','Time slots · IST (10:00,16:00)')}<div className="flex justify-between">{'SMTWTFS'.split('').map((day,i)=>{
        const on=n.days?.includes(String(i));
        return <button key={i} className={`size-7 rounded-full ${on?'bg-indigo-600 text-white':'bg-[var(--bg-input)]'}`} aria-pressed={on} onClick={()=>edit('days',on?n.days?.replace(String(i),''):(n.days||'')+i)}>{day}</button>;
      })}</div></>}
      {toggle('once','Only once per record')}{toggle('stopReply','Stop on customer reply')}
      {source==='payments'&&toggle('onlyDue','Stop when overdue balance clears')}
      {text('cap','Recipient daily limit (1–10)','number')}
      <p>Entry conditions · rechecked at every step</p>
    </>}
    {['condition','trigger'].includes(n.kind)&&<Conditions group={{rules:n.rules,join:n.join}} patch={patch} fields={fields} ops={library.ops}/>}
    {n.kind==='wait'&&<>{text('amount','Wait for','number')}{choose('unit','Duration',['minutes','hours','days','business days'])}
      {choose('anchor','From date field (blank = now)',['',...fields])}{text('time','At time · IST (optional)','time')}<p>Business days: Monday to Friday. Test overrides: changes.{n.id}</p></>}
    {['task','notify'].includes(n.kind)&&<label>Employee<select className={select} value={n.employee||''} onChange={e=>edit('employee',e.target.value)}><option value="">Choose recipient</option>{library.employees.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
    {n.kind==='task'&&text('hours','Due in hours','number')}
    {n.kind==='email'&&text('subject','Subject')}
    {['email','task','notify','note'].includes(n.kind)&&<><label>Text<textarea className={textareaClass} rows={5} value={n.body||''} onChange={e=>edit('body',e.target.value)}/></label>
      <div className="flex flex-wrap gap-1">{fields.map(f=><button key={f} className="rounded bg-indigo-500/10 px-1.5 py-1 text-[10px]" onClick={()=>edit('body',(n.body||'')+`{{${f}}}`)}>{f}</button>)}</div></>}
    {['campaign','whatsapp'].includes(n.kind)&&<>
      {choose('purpose','Consent purpose',n.kind==='campaign'?['marketing']:['quotation','followup','payment','dispatch','marketing'])}
      <TemplateFields n={n} patch={patch} fields={fields} account={account} sandbox={library.sandbox}/>
    </>}
  </section>;
}
