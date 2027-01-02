import { useCallback } from 'react';
import { useLiveQuery } from '@/hooks/useLiveData';
import { getCatalog } from '@/integrations/messaging';
import { labels,type Library,type Step } from '@/integrations/workflows';
import { Conditions,type Patch } from './WorkflowConditions';
import { AdvancedConfig } from './WorkflowAdvancedConfig';
import { ExpressionField } from './WorkflowMapping';
import { inputClass as input,selectClass as select,textareaClass } from './gateway-ui';

const options=(items:string[])=>items.map(k=><option key={k} value={k}>{k}</option>);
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

export function Inspector({n,patch,source,library,account,nodes}:{n:Step;patch:Patch;source:string;library:Library;account:string;nodes:Step[]}) {
  const fields=library.fields[source]||[];
  const lists=nodes.filter(s=>s.id!==n.id&&['search','merge'].includes(s.kind));
  const edit=(key:string,value:unknown)=>patch({[key]:value});
  const text=(key:string,name:string,type='text')=><label>{name}<input className={input} type={type} value={String(n[key]??'')} onChange={e=>edit(key,type==='number'?Number(e.target.value):e.target.value)}/></label>;
  const choose=(key:string,name:string,items:string[])=><label>{name}<select className={select} value={String(n[key]||'')} onChange={e=>edit(key,e.target.value)}>{options(items)}</select></label>;
  const toggle=(key:string,name:string)=><label><input type="checkbox" checked={!!n[key]} onChange={e=>edit(key,e.target.checked)}/> {name}</label>;
  return <section className="space-y-3 text-xs [&_label]:block [&_label]:space-y-1">
    <strong className="text-base">{labels[n.kind]}</strong>
    {text('label','Node name')}
    {n.kind==='trigger'&&<>
      <label>CRM source<select disabled={library.root===false} className={select} value={source} onChange={e=>patch({source:e.target.value,rules:[],mode:e.target.value==='payments'?'schedule':'created',field:'id'})}>{options(Object.keys(library.fields))}</select></label>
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
    {['condition','trigger'].includes(n.kind)&&<Conditions group={{rules:n.rules,join:n.join}} patch={patch} fields={n.kind==='trigger'?fields:[...fields,...lists.map(s=>`nodes.${s.id}.count`),...nodes.flatMap(s=>(s.outputs||[]).map(o=>`nodes.${s.id}.${o.name}`))]} ops={library.ops}/>}
    {n.kind==='merge'&&<>
      {choose('mode','Merge strategy',['branch','append','match'])}
      {n.mode==='branch'?<p>Connect alternative paths here. The branch taken continues to the next step.</p>:<>
        <p>Run both lookups on this path before merging. Match returns pairs under left and right.</p>
        {['left','right'].map(k=><label key={k}>{k} records<select className={select} value={String(n[k]||'')} onChange={e=>edit(k,e.target.value)}>
          <option value="">Choose output</option>{lists.map(s=><option key={s.id} value={`nodes.${s.id}.records`}>{s.label||labels[s.kind]} · {s.id.slice(0,8)}</option>)}
        </select></label>)}
        {n.mode==='match'&&text('field','Match on field')}
      </>}
    </>}
    {n.kind==='sla'&&<>
      <p>{source==='work'?'Open tasks only. Reminder and breach go to the current assignee.':'Choose work as the CRM source on Start.'}</p>
      {text('minutes','Minutes from creation · 0 = task due date','number')}
      {text('before','Reminder minutes before · 0 = off','number')}
      {text('after','Escalation minutes after','number')}
      <label>Escalate to<select className={select} value={n.employee||''} onChange={e=>edit('employee',e.target.value)}><option value="">Choose manager</option>{library.employees.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      {['reminder','breach','escalation'].map(k=><ExpressionField key={k} label={`${k} template`} value={String(n[k]||'')} change={v=>edit(k,v)}/>)}
    </>}
    {n.kind==='wait'&&<>{text('amount','Wait for','number')}{choose('unit','Duration',['minutes','hours','days','business days'])}
      {choose('anchor','From date field (blank = now)',['',...fields])}{text('time','At time · IST (optional)','time')}<p>Business days: Monday to Friday. Test overrides: changes.{n.id}</p></>}
    {['task','notify'].includes(n.kind)&&<label>Employee<select className={select} value={n.employee||''} onChange={e=>edit('employee',e.target.value)}><option value="">Choose recipient</option>{library.employees.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
    {n.kind==='task'&&text('hours','Due in hours','number')}
    {n.kind==='email'&&<ExpressionField label="Subject" value={n.subject||''} change={subject=>patch({subject})}/>}
    {n.kind==='email'&&text('toField','Recipient field (blank = email; e.g. item.email)')}
    {n.kind==='whatsapp'&&text('phoneField','Phone field (blank = phone; e.g. item.phone)')}
    {['email','task','notify'].includes(n.kind)&&<ExpressionField label={n.kind==='task'?'Task title':'Text'} multiline value={n.body||''} change={body=>patch({body})}/>}
    {['campaign','whatsapp'].includes(n.kind)&&<>
      {choose('purpose','Consent purpose',n.kind==='campaign'?['marketing']:['quotation','followup','payment','dispatch','marketing'])}
      <TemplateFields n={n} patch={patch} fields={fields} account={account} sandbox={library.sandbox}/>
    </>}
    <AdvancedConfig n={n} patch={patch} library={library} fields={fields}/>
  </section>;
}
