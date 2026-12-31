"use client";

import { useCallback, useState } from 'react';
import { Badge, Button } from '@/components/ui';
import { useLiveQuery } from '@/hooks/useLiveData';
import { useUnsavedWork } from '@/hooks/useUnsavedWork';
import { getCatalog, perform, titles, type Catalog, type Kind, type Rule, type Template } from '@/integrations/messaging';
import { inputClass, selectClass, textareaClass } from './gateway-ui';

const box = 'space-y-3 rounded-xl border border-[var(--border-card)] p-4 text-xs text-[var(--text-secondary)]';
type Run = (action:string,body:object) => Promise<void>;

function Bubble({ template:t, text }: { template:Template; text?:string }) {
  return <div className="space-y-2 rounded-xl bg-emerald-500/10 p-4 text-[var(--text-primary)]">
    {t.header_type === 'DOCUMENT' && <strong>PDF attachment</strong>}
    {t.header_text && <strong>{t.header_text}</strong>}
    <p className="whitespace-pre-wrap">{text || t.body_text}</p>
    {t.footer_text && <p className="opacity-70">{t.footer_text}</p>}
    {t.buttons?.map((b,i) => <div className="border-t pt-2 text-center" key={i}>{b.text}</div>)}
  </div>;
}

function Draft({ run, busy }: { run:Run;busy:boolean }) {
  const [body, setBody] = useState('');
  const [document, setDocument] = useState(false);
  const [dirty,setDirty] = useState(false);
  useUnsavedWork('apflow-template',dirty);
  const keys = Array.from(new Set(Array.from(body.matchAll(/{{\s*([a-zA-Z0-9_]+)\s*}}/g), m=>m[1])));
  return <details className={box}><summary className="cursor-pointer font-bold">+ Create WhatsApp template</summary>
    <form className="space-y-3" onChange={()=>setDirty(true)} onSubmit={e=>{
      e.preventDefault(); const form=new FormData(e.currentTarget);
      const samples=Object.fromEntries(keys.map(k=>[k,form.get(`example_${k}`)]));
      void run('create',{...Object.fromEntries(form), samples});
    }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>Name<input className={inputClass} name="name" placeholder="quotation_delivery" pattern="[a-z0-9_]+" required /></label>
        <label>Language code<input className={inputClass} name="language" defaultValue="en_US" required /></label>
        <label>Category<select className={selectClass} name="category"><option>UTILITY</option><option>MARKETING</option></select></label>
      </div>
      <label className="block">Header<select className={selectClass} name="header_type" onChange={e=>setDocument(e.target.value==='DOCUMENT')}><option>NONE</option><option>DOCUMENT</option></select></label>
      {document && <label className="block">Non-confidential sample PDF for Meta review<input className={inputClass} type="url" name="header_media_url" placeholder="https://…" required /></label>}
      <label className="block">Message<textarea name="body_text" className={textareaClass} required value={body} onChange={e=>setBody(e.target.value)} placeholder="Dear {{1}}, please find quotation {{2}} attached." /></label>
      {keys.map(k=><label className="block" key={k}>Example for {`{{${k}}}`}<input className={inputClass} required name={`example_${k}`} /></label>)}
      <label className="block">Footer<input className={inputClass} name="footer_text" /></label>
      <Button type="submit" size="sm" disabled={busy}>Save draft in ap_flow</Button>
    </form>
  </details>;
}

function Editor({ kind, rule, data, account, run, busy }: {kind:Kind;rule?:Rule;data:Catalog;account:string;run:Run;busy:boolean}) {
  const cfg=rule?.config;
  const [templateId,select]=useState(cfg?.template.id || '');
  const [mapping,map]=useState<Record<string,string>>(cfg?.mapping || {});
  const [ref,setRef]=useState('');
  const [preview,setPreview]=useState<{text:string;phone:string;label:string;attachment:string;params:Record<string,string>}>();
  const [error,setError]=useState('');
  const [dirty,setDirty]=useState(false);
  useUnsavedWork('apflow-rule-'+kind,dirty);
  const options=data.templates.filter(t=>t.status==='APPROVED' && (t.header_type==='DOCUMENT' || (kind==='followup' && ['NONE','TEXT'].includes(t.header_type))));
  const t=options.find(t=>t.id===templateId);
  return <form className={box} onChange={()=>{setDirty(true);setPreview(undefined);setError('');}} onSubmit={async e=>{
    e.preventDefault(); const form=new FormData(e.currentTarget);
    const input={...Object.fromEntries(form),kind,templateId,mapping,instanceKey:account,ref};
    if ((e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='publish') {
      await run('publish',input);
    } else {
      if (!ref) return setError('Enter a quote or dispatch proof ID for the preview.');
      try { setPreview(await perform<NonNullable<typeof preview>>('preview',input)); }
      catch(e:any){setError(e.message);}
    }
  }}>
    <div className="flex flex-wrap items-center gap-2"><strong className="mr-auto">{titles[kind]}</strong>
      <Badge tone={rule?.enabled?'success':'neutral'}>{rule?.enabled?'Active':rule?'Paused':'Not configured'}</Badge>
      {!!rule?.enabled && <Button type="button" variant="secondary" size="sm" onClick={()=>run('pause',{kind})} disabled={busy}>Pause</Button>}
    </div>
    <p>{kind==='dispatch'?'One message per committed shipment, with its own verified invoice.':kind==='quotation'?'Once per newly sent quotation, with its PDF. A three-minute delay allows cancellation.':'Automatically starts for new sent quotations. Stops on reply, closure, opt-out or the limit.'}</p>
    <p>Recipient: {kind==='dispatch'?'accepted quotation contact linked to the order':'quotation contact'} · WhatsApp opt-in required.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>Region<input name="region" className={inputClass} defaultValue={cfg?.region} placeholder="All regions" /></label>
      <label>Minimum value (₹)<input type="number" min="0" step="0.01" name="minimum" className={inputClass} defaultValue={cfg?.minimum||0} /></label>
    </div>
    {kind==='followup' && <div className="grid gap-3 sm:grid-cols-3">
      <label>Every N days<input name="days" className={inputClass} type="number" min="1" max="90" defaultValue={cfg?.days||1} required /></label>
      <label>Time (IST)<input name="time" className={inputClass} type="time" defaultValue={cfg?.time||'10:00'} required /></label>
      <label>Maximum sends<input name="limit" className={inputClass} type="number" min="1" max="30" defaultValue={cfg?.limit||5} required /></label>
    </div>}
    <label className="block">Approved template<select className={selectClass} required value={t?.id||''} onChange={e=>{select(e.target.value);map({});}}>
      <option value="">Select template{kind==='followup'?'':' with document header'}</option>
      {options.map(item=><option key={item.id} value={item.id}>{item.name} · {item.language}</option>)}
    </select></label>
    {t && <div className="grid gap-4 md:grid-cols-2"><div className="space-y-2">
      {t.variables.map(k=><div key={k} className="flex items-center gap-2"><code>{`{{${k}}}`}</code>
        <select className={selectClass} required aria-label={`Map ${k}`} value={mapping[k]?.startsWith('fixed:')?'fixed:':mapping[k]||''} onChange={e=>map({...mapping,[k]:e.target.value})}>
          <option value="">Choose field</option>{data.fields[kind].map(f=><option key={f}>{f}</option>)}<option value="fixed:">Fixed value</option>
        </select>
        {mapping[k]?.startsWith('fixed:') && <input required className={inputClass} value={mapping[k].slice(6)} onChange={e=>map({...mapping,[k]:'fixed:'+e.target.value})} />}
        {preview && <span>{preview.params[k]}</span>}
      </div>)}
      <input className={inputClass} placeholder={kind==='dispatch'?'Dispatch proof ID':'Quotation ID'} value={ref} onChange={e=>setRef(e.target.value)} />
      <Button type="submit" size="sm" variant="secondary" value="preview">Preview with CRM data</Button>
      {error && <p role="alert">{error}</p>}
    </div><div className="space-y-2">{preview && <p>{preview.label} · +{preview.phone} · {preview.attachment}</p>}<Bubble template={t} text={preview?.text}/></div></div>}
    <p>Publishing applies to new events and remaining scheduled sends. Only you can change the template and its values.</p>
    <Button size="sm" type="submit" value="publish" disabled={busy||!t}>Save and activate</Button>
  </form>;
}

export function Messaging({account,templates}:{account:string;templates:boolean}) {
  const [kind,choose]=useState<Kind>('quotation');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const query=useLiveQuery(useCallback(()=>getCatalog(account),[account]),{events:[],deps:[account]});
  const data=query.data;
  const run:Run=async(action,body)=>{
    setBusy(true);setNotice('');
    try { const result=await perform(action,{instanceKey:account,...body});setNotice(result.message);query.refresh(); }
    catch(e:any){setNotice(e.message);}finally{setBusy(false);}
  };
  const rule=data?.rules.find(r=>r.kind===kind);
  if(!account) return <p className={box}>Connect an ap_flow account before configuring WhatsApp automation.</p>;
  return <div className="space-y-3">
    {notice && <p role="status" className={box}>{notice}</p>}
    {!!query.error && <p role="alert" className={box}>{String(query.error)}</p>}
    {query.loading && <p>Loading templates…</p>}
    {templates ? <>
      <Button size="sm" variant="secondary" disabled={busy} onClick={()=>run('sync',{})}>Sync with Meta</Button>
      <Draft busy={busy} run={run}/>
      {data?.templates.map(t=><details className={box} key={t.id}><summary className="cursor-pointer">{t.name} · {t.language} · {t.category} · {t.status}</summary>
        <Bubble template={t}/>{t.status==='DRAFT' && <Button size="sm" disabled={busy} onClick={()=>run('submit',{templateId:t.id})}>Submit to Meta</Button>}
      </details>)}
    </> : data && <>
      <div className="grid gap-2 sm:grid-cols-3">{(Object.keys(titles) as Kind[]).map(k=><Button key={k} size="sm" variant={k===kind?'primary':'secondary'} onClick={()=>choose(k)}>{titles[k]}</Button>)}</div>
      {rule && rule.instanceKey!==account ? <p className={box}>Managed through {rule.instanceKey}. Select that account to edit.</p> :
        <Editor key={kind+(rule?.version||'')} kind={kind} account={account} rule={rule} data={data} run={run} busy={busy}/>}
    </>}
  </div>;
}
