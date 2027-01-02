import { useCallback } from 'react';
import { useLiveQuery } from '@/hooks/useLiveData';
import { getCatalog } from '@/integrations/messaging';
import { labels,type Library,type Step } from '@/integrations/workflows';
import { Conditions,type Patch } from './WorkflowConditions';
import { AdvancedConfig } from './WorkflowAdvancedConfig';
import { ExpressionField } from './WorkflowMapping';
import { VisualNumberField } from './WorkflowVariableField';
import { MESSAGING } from '@/integrations/workflow-catalog';
import { recordFree,sourceFields } from '@/integrations/workflow-triggers';
import { StartFieldsEditor } from './WorkflowStartFields';
import { StartSettings,type Starting } from './WorkflowStartSettings';
import { ScheduleFields,StageMoveFields } from './WorkflowTriggerTiming';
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

/** The AP Flow connection is shared by every messaging step of a workflow. */
export type Connection={accounts:string[];change:(account:string)=>void};
function ConnectionField({account,connection}:{account:string;connection?:Connection}) {
  const accounts=[...new Set([...(connection?.accounts||[]),account].filter(Boolean))];
  return <label>AP Flow connection<select className={select} disabled={!connection} value={account} onChange={e=>connection?.change(e.target.value)}><option value="">{accounts.length?'Choose a connection':'No AP Flow connection yet'}</option>{options(accounts)}</select>
    {!accounts.length&&<span className="block opacity-70">Add one in Integrations → AP Flow.</span>}</label>;
}

export function Inspector({n,patch,source,library,account,nodes,connection,starting,hideHeader=false,hideName=false}:{connection?:Connection;starting?:Starting;n:Step;patch:Patch;source:string;library:Library;account:string;nodes:Step[];hideHeader?:boolean;hideName?:boolean}) {
  const fields=sourceFields(library,nodes.find(s=>s.kind==='trigger')),free=n.kind==='trigger'&&recordFree(source);
  const lists=nodes.filter(s=>s.id!==n.id&&['search','merge','aggregate','foreach','filter'].includes(s.kind));
  const edit=(key:string,value:unknown)=>patch({[key]:value});
  const text=(key:string,name:string,type='text')=>type==='number'
    ? <VisualNumberField label={name} value={n[key] as number|string|undefined} change={value=>edit(key,value)}/>
    : <label>{name}<input className={input} type={type} value={String(n[key]??'')} onChange={e=>edit(key,e.target.value)}/></label>;
  const choose=(key:string,name:string,items:string[])=><label>{name}<select className={select} value={String(n[key]||'')} onChange={e=>edit(key,e.target.value)}>{options(items)}</select></label>;
  const toggle=(key:string,name:string)=><label><input type="checkbox" checked={!!n[key]} onChange={e=>edit(key,e.target.checked)}/> {name}</label>;
  const events=library.businessEvents?.[source]||[];
  // A dispatch has no stored stage of its own, so a change on it would never fire.
  const modes=source==='payments'?['schedule','manual']:['created','updated',...(library.stages?.[source]||n.mode==='changed'?['changed']:[]),'schedule','manual',...(events.length?['business']:[])];
  const transitions=library.transitions||['ACKNOWLEDGED','IN_PROGRESS','BLOCKED','DONE','CANCELLED','OPEN'];
  const employeeSelect=<label>Employee<select className={select} value={n.employee||''} onChange={e=>edit('employee',e.target.value)}><option value="">Choose recipient</option>{library.employees.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>;
  const recipientFields=(name:string)=>{
    const mode=String(n.recipient||'explicit');
    return <>
      <label>{name}<select className={select} value={mode} onChange={e=>edit('recipient',e.target.value)}>{options(['explicit','field','assignee','actor','salesperson','manager','head','owner','recordOwner','taskAssignee','department','departmentHead','role','team','region','management'])}</select></label>
      {mode==='field'?<ExpressionField label="Employee ID field" value={String(n.employeePath||'')} change={v=>edit('employeePath',v)}/>:
        mode==='explicit'?employeeSelect:<>
        {mode==='department'||mode==='team'?<ExpressionField label="Department or team" value={String(n.department||'')} change={v=>edit('department',v)}/>:null}
        {mode==='role'?<ExpressionField label="Role key" value={String(n.role||'')} change={v=>edit('role',v)}/>:null}
        <p>Resolved dynamically from the CRM organization, task owner or event context. A missing or ambiguous recipient creates an assignment exception.</p></>}
    </>;
  };
  return <section className="space-y-3 text-xs [&_label]:block [&_label]:space-y-1">
    {!hideHeader&&<div className="flex items-center justify-between gap-2"><strong className="text-base">{labels[n.kind]}</strong>{n.kind!=='trigger'&&<label className="flex items-center gap-1 text-[10px]"><input type="checkbox" checked={!!n.disabled} onChange={e=>edit('disabled',e.target.checked)}/> Disabled</label>}</div>}
    {!hideName&&text('label','Node name')}
    {free&&n.mode==='schedule'&&<><p>Runs once at each time below. It needs no CRM record; add <strong>Find CRM records</strong> next to work through a list.</p><ScheduleFields n={n} patch={patch}/></>}
    {free&&n.mode!=='schedule'&&<StartSettings n={n} patch={patch} starting={starting}/>}
    {MESSAGING.includes(n.kind)&&<ConnectionField account={account} connection={connection}/>}
    {n.kind==='trigger'&&!free&&<>
      <label>CRM source<select disabled={library.root===false} className={select} value={source} onChange={e=>patch({source:e.target.value,rules:[],mode:e.target.value==='payments'?'schedule':'created',field:library.stages?.[e.target.value]?.[0]||'id',eventType:'',fromValue:'',toValue:''})}>{options(Object.keys(library.fields))}</select></label>
      <label>Start when<select className={select} value={String(n.mode||'created')} onChange={e=>{const mode=e.target.value;patch({mode,...(mode==='business'?{eventType:n.eventType||events[0]||''}:{})});}}>{options(modes)}</select></label>
      {n.mode==='business'&&<label>Business event<select className={select} value={String(n.eventType||'')} onChange={e=>edit('eventType',e.target.value)}><option value="">Choose event</option>{events.map(k=><option key={k}>{k}</option>)}</select></label>}
      {n.mode==='changed'&&<label>Field changes<select className={select} value={String(n.field||'')} onChange={e=>patch({field:e.target.value,fromValue:'',toValue:''})}>{options(fields.filter(f=>!/[.]/.test(f)&&!['replied','slot','weekday'].includes(f)))}</select></label>}
      {n.mode==='changed'&&<StageMoveFields n={n} patch={patch} library={library}/>}
      {n.mode==='changed'&&!n.fromValue&&!n.toValue&&toggle('includeCreated','Include newly created records')}
      {n.mode==='schedule'&&<ScheduleFields n={n} patch={patch}/>}
      {toggle('once','Only once per record')}{toggle('stopReply','Stop on customer reply')}
      {source==='payments'&&toggle('onlyDue','Stop when overdue balance clears')}
      {text('cap','Recipient daily limit (1–10)','number')}
      {n.mode==='manual'&&<StartFieldsEditor n={n} patch={patch}/>}
      <p>Entry conditions · rechecked at every step</p>
    </>}
    {['router','switch'].includes(n.kind)&&<p>Set two conditions in order, one per route. {n.kind==='router'?'All matches run in order. End each route with End; done continues after all routes.':'First match wins.'} Fallback runs if neither matches.</p>}
    {!free&&['condition','trigger','switch','router'].includes(n.kind)&&<Conditions routes={['switch','router'].includes(n.kind)} group={{rules:n.rules,join:n.join}} patch={patch} fields={n.kind==='trigger'?fields:[...fields,...lists.map(s=>`nodes.${s.id}.count`),...nodes.flatMap(s=>(s.outputs||[]).map(o=>`nodes.${s.id}.${o.name}`))]} ops={library.ops}/>}
    {['aggregate','foreach','filter'].includes(n.kind)&&<>
      <label>Array field<select className={select} value={n.items||'records'} onChange={e=>edit('items',e.target.value)}>
        <option value="records">Latest records</option>{lists.map(s=><option key={s.id} value={`nodes.${s.id}.records`}>{s.label||labels[s.kind]} · {s.id.slice(0,6)}</option>)}
        <option value="item.records">Current group</option>{options(fields)}
      </select></label>
      {n.kind==='filter'?<>
        <p>Keep only rows matching these conditions. The result replaces <code>records</code> for the next node.</p>
        <Conditions group={{rules:n.rules||[],join:n.join}} patch={patch} fields={[...new Set([...fields,...Object.values(library.fields).flat()])]} ops={library.ops}/>
      </>:n.kind==='aggregate'?<>{text('field','Group by field · blank for all')}{text('amountField','Sum field · optional')}<p>Each group returns key, count, total and records.</p></>:text('collect','Collect output path · e.g. nodes.task.id')}
    </>}
    {n.kind==='merge'&&<>
      {choose('mode','Merge strategy',['branch','append','match','position','combine'])}
      {n.mode==='combine'&&choose('duplicate','Duplicate fields',['keep','drop','rename'])}
      {n.mode==='match'&&choose('duplicate','Duplicate matches',['all','first','drop','right'])}
      {n.mode==='branch'?<p>Connect alternative paths here. The branch taken continues to the next step.</p>:<>
        <p>Run both lookups on this path before merging. Match returns pairs under left and right.</p>
        {['left','right'].map(k=><label key={k}>{k} records<select className={select} value={String(n[k]||'')} onChange={e=>edit(k,e.target.value)}>
          <option value="">Choose output</option>{lists.map(s=><option key={s.id} value={`nodes.${s.id}.records`}>{s.label||labels[s.kind]} · {s.id.slice(0,8)}</option>)}
        </select></label>)}
        {n.mode==='match'&&<>{text('field','Left field')}{text('rightField','Right field · blank for same')}</>}
      </>}
    </>}
    {n.kind==='sla'&&<>
      <p>{source==='work'?'Open tasks only. Reminder and breach go to the current assignee.':'Choose work as the CRM source on Start.'}</p>
      {choose('clock','SLA calendar',['continuous','company','shift'])}
      {n.clock==='company'&&<div className="grid grid-cols-2 gap-2">{text('open','Open · HH:mm')}{text('close','Close · HH:mm')}</div>}
      {text('minutes','Completion minutes from creation · 0 = task due date','number')}
      {text('before','Reminder minutes before · 0 = off','number')}
      {text('after','Escalation minutes after','number')}
      {text('ackMinutes','Acknowledgement minutes · 0 = off','number')}
      {recipientFields('SLA recipient')}
      {text('headAfter','Head escalation minutes after · 0 = off','number')}
      {toggle('pauseBlocked','Pause the clock while the task is blocked')}
      {toggle('resetAssignment','Restart the clock when the assignee changes')}
      {toggle('reopen','Restart the clock when a closed task is reopened')}
      {['reminder','breach','escalation'].map(k=><ExpressionField key={k} label={`${k} template`} value={String(n[k]||'')} change={v=>edit(k,v)}/>)}
      {!!n.ackMinutes&&<ExpressionField label="acknowledgement template" value={String(n.ackBody||'')} change={v=>edit('ackBody',v)}/>}
      {!!n.headAfter&&<ExpressionField label="head escalation template" value={String(n.head||'')} change={v=>edit('head',v)}/>}
    </>}
    {n.kind==='transition'&&<>
      <p>Changes the task status through the CRM task engine. Use a task trigger, or map a Task ID from another CRM source.</p>
      {source!=='work'&&text('taskId','Task ID path · e.g. item.id or nodes.search.records.0.id')}
      <label>New status<select className={select} value={String(n.to||'DONE')} onChange={e=>edit('to',e.target.value)}>{options(transitions)}</select></label>
      {text('body','Transition note')}
    </>}
    {n.kind==='wait'&&<>{text('amount','Wait for','number')}{choose('unit','Duration',['minutes','hours','days','business days'])}
      {choose('anchor','From date field (blank = now)',['',...fields])}{text('time','At time · IST (optional)','time')}<p>Business days: Monday to Friday. Test overrides: changes.{n.id}</p></>}
    {['task','notify'].includes(n.kind)&&recipientFields('Recipient')}
    {n.kind==='task'&&text('hours','Due in hours','number')}
    {n.kind==='email'&&<ExpressionField label="Subject" value={n.subject||''} change={subject=>patch({subject})}/>}
    {n.kind==='email'&&<ExpressionField label="Recipient email field (blank = email)" value={String(n.toField||'')} change={toField=>edit('toField',toField)}/>}
    {n.kind==='whatsapp'&&<ExpressionField label="Phone field (blank = phone)" value={String(n.phoneField||'')} change={phoneField=>edit('phoneField',phoneField)}/>}
    {['email','task','notify'].includes(n.kind)&&<ExpressionField label={n.kind==='task'?'Task title':'Text'} multiline value={n.body||''} change={body=>patch({body})}/>}
    {['campaign','whatsapp'].includes(n.kind)&&<>
      {choose('purpose','Consent purpose',n.kind==='campaign'?['marketing']:['quotation','followup','payment','dispatch','marketing'])}
      <TemplateFields n={n} patch={patch} fields={fields} account={account} sandbox={library.sandbox}/>
    </>}
    <AdvancedConfig n={n} patch={patch} library={library} fields={fields}/>
  </section>;
}
