import { useState } from 'react';
import { Badge,Button,Pager,SearchMultiSelect,SearchSelect,type SearchOption } from '@/components/ui';
import { usePagedQuery } from '@/hooks/usePagedQuery';
import type { Paged } from '@/lib/paging';
import { useUnsavedWork } from '@/hooks/useUnsavedWork';
import { command,path } from '@/integrations/workflows';
import { inputClass,textareaClass } from './gateway-ui';
import { useRecipientOptions } from '@/ops/useOps';

type Action={kind:string;params:Record<string,unknown>};
type EventRule={id:string;name:string;eventType:string;version:number;conditionJson:string;priority:number;
  enabled:boolean;actions:Action[];route?:{mode:string;sourceVersion:number;graph:string;draft:string;revision:number;
    published:number;observations?:number;hits?:number;cleanDays?:number;differences?:number;problem?:string;
    ready:boolean;workflowId?:string;linked?:boolean;visualRevision?:number;workflowRevision?:number}};

function EventRoute({row,refresh,sandbox,options,openWorkflow}:{row:EventRule;refresh:()=>void;sandbox:boolean;options?:SearchOption[];openWorkflow?:(id:string)=>void}) {
  const {route}=row;
  const [actions,set]=useState<Action[]>(()=>route?JSON.parse(route.draft).actions:row.actions);
  const [dirty,edit]=useState(false),[busy,lock]=useState(false),[error,warn]=useState('');
  useUnsavedWork(`ops-route-${row.id}`,dirty);
  const stale=route&&route.sourceVersion!==row.version;
  const active=route&&!stale&&route.mode!=='legacy';
  // A converted rule is edited in the builder and published here.
  const editable=active&&!route.linked;
  const unpublished=active&&route.linked&&route.workflowRevision!==route.visualRevision;
  function change(index:number,params:Action['params']) {
    set(actions.map((v,j)=>j===index?{...v,params}:v));edit(true);
  }
  async function apply(action:string) {
    if(action==='cutover'&&!window.confirm('Switch this rule to workflow delivery? The legacy plan will stop delivering.')) return;
    lock(true);warn('');
    try {
      const result=await command(action,{id:row.id,version:row.version,revision:route?.revision||0,actions});
      edit(false);refresh();
      if(action==='convert') openWorkflow?.(result.id);
    } catch(e) {warn(e instanceof Error?e.message:String(e));}
    finally {lock(false);}
  }
  async function convert() {
    lock(true);warn('');
    try {
      const result=await command('convert',{id:row.id,version:row.version});
      refresh();openWorkflow?.(result.id);
    } catch(e) {warn(e instanceof Error?e.message:String(e));}
    finally {lock(false);}
  }
  const control=(key:string,label:string,disabled=false)=><Button size="sm" variant="secondary" disabled={busy||disabled} onClick={()=>void apply(key)}>{label}</Button>;
  return <article className="space-y-3 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
    <div className="flex flex-wrap items-center gap-2">
      <strong className="mr-auto">{row.name||row.eventType} · {row.eventType} · priority {row.priority}</strong>
      <Badge tone={route?.mode==='live'&&!stale?'success':'neutral'}>{!row.enabled?'Disabled':stale?'Source changed · legacy':route?.mode||'Legacy'}</Badge>
      {(!active&&route?.mode!=='live')&&control('shadow','Import into shadow')}
      {route?.mode==='shadow'&&!stale&&control('cutover','Switch delivery',sandbox||dirty||!row.enabled||route.graph!==route.draft||!route.ready)}
      {active&&route.linked&&control('publishRoute',route.mode==='shadow'?'Publish & restart comparison':'Publish changes',!unpublished||route.mode==='live'&&sandbox)}
      {route&&route.mode!=='legacy'&&control('rollback',route.mode==='live'?'Roll back':'Stop comparison')}
      {route?.workflowId?<Button size="sm" variant="secondary" disabled={busy} onClick={()=>openWorkflow?.(route.workflowId!)}>Open visual workflow</Button>:
        <Button size="sm" variant="secondary" disabled={busy} onClick={()=>void convert()}>Convert to visual workflow</Button>}
    </div>
    {route?.linked&&<p>{!active?`Visual draft v${route.workflowRevision} is used once this rule is imported into shadow.`:
      !route.visualRevision?`This route still uses the original rule. Publish to use visual v${route.workflowRevision}.`:
      unpublished?`Using visual v${route.visualRevision}. Draft v${route.workflowRevision} changes nothing until you publish it here.`:
      `Using visual v${route.visualRevision}. Later drafts change nothing until you publish them here.`}</p>}
    {route&&<p>Published v{route.published} · {route.observations||0} comparisons · {route.hits||0} matches · {route.cleanDays||0}/7 days · {route.differences||0} differences {route.problem}</p>}
    <details><summary className="cursor-pointer font-semibold text-indigo-500">{route?.linked?'Original rule: event':'Event'} → {actions.map(a=>a.kind).join(' → ')}</summary>
      <pre className="my-2 whitespace-pre-wrap break-all">Match: {row.conditionJson}</pre>
      {actions.map((a,i)=><div key={i} className="my-2 space-y-2 rounded-lg bg-[var(--bg-input)] p-3">
        <b>{i+1} · {a.kind}</b>
        <p className="break-all">{JSON.stringify(a.params)}</p>
        {editable&&options&&a.kind==='notify'&&<SearchMultiSelect options={options} values={Array.isArray(a.params.employeeIds)?a.params.employeeIds:[]}
          onChange={employeeIds=>change(i,{...a.params,employeeIds})} placeholder="Add recipients…" emptyText="Pick at least one person"/>}
        {editable&&options&&a.kind==='task'&&<SearchSelect options={options} value={String(a.params.assigneeId||'')}
          onChange={assigneeId=>change(i,{...a.params,assigneeId})} placeholder="Assign to…" clearLabel={null}/>}
        {editable&&a.kind!=='ignore'&&(row.id==='builtin:inbound-sla'?['body']:a.kind==='task'?['title']:['title','body']).map(field=><label className="block" key={field}>{field} template
          <textarea className={textareaClass} rows={2} value={String(a.params[field]??'')} placeholder="Use inherited text or {{entityId}}" onChange={e=>{
            const params={...a.params};if(e.target.value)params[field]=e.target.value;else delete params[field];
            change(i,params);
          }}/></label>)}
      </div>)}
      {editable&&<div className="flex gap-2">{control('editRoute','Save draft',!dirty)}{control('publishRoute',route.mode==='shadow'?'Publish & restart comparison':'Publish changes',dirty||route.graph===route.draft||route.mode==='live'&&sandbox)}</div>}
    </details>
    {error&&<p role="alert" className="text-rose-500">{error}</p>}
  </article>;
}

export function WorkflowInventory({openWorkflow}:{openWorkflow?:(id:string)=>void}={}) {
  const q=usePagedQuery<EventRule,Paged<EventRule>&{sandbox:boolean;builtins:EventRule[]}>(path,{events:['integrations'],filters:{kind:'inventory'}});
  const options=useRecipientOptions();
  return <div className="space-y-3 text-xs">
    <div className="space-y-2 rounded-xl bg-indigo-500/5 p-4">
      <strong>Ops event routes · {q.total}</strong>
      <p>Shadow compares the tasks and notifications each person would receive. Only one plan delivers. Switching requires seven complete IST days with matches and no differences. Source edits return delivery to Ops.</p>
      <p>Use Event rules to classify new events and simulate sourcing policies. Change recipients and messages after switching to keep shadow comparisons identical.</p>
    </div>
    {q.data?.builtins.map(r=><EventRoute key={`${r.id}:${r.route?.revision}`} row={r} refresh={q.refresh} sandbox={!!q.data?.sandbox} openWorkflow={openWorkflow}/>)}
    <input className={inputClass} aria-label="Search Ops rules" placeholder="Search rule name or event" value={q.q} onChange={e=>q.setQ(e.target.value)}/>
    {q.error?<p role="alert">{String(q.error)}</p>:q.loading?'Loading…':!q.total?'No matching Ops rules':null}
    {q.rows.map(row=><EventRoute key={`${row.id}:${row.version}:${row.route?.revision}`} row={row} options={options} refresh={q.refresh} sandbox={!!q.data?.sandbox} openWorkflow={openWorkflow}/>)}
    <Pager page={q.page} limit={q.limit} total={q.total} totalPages={q.totalPages} onPage={q.setPage} noun="rules"/>
  </div>;
}
