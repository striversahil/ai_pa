// Safe CRM write actions. Only allow-listed, blank-field fills through the
// owning domain services. No direct core_* SQL, no status or money changes.
import { updateCustomer } from '../master-data/service';
import { transitionTask } from '../core/projectors';
import { recordTransitionMeta } from '../ops/work';
import { prisma } from '../../shared/prisma-d1';
import { updateCaptureLead } from '../core/leads';
import { requireInput as check } from '../ap-flow/messaging/pure';
import { interpolate,trigger,UPDATE_FIELDS,type Data,type Graph,type Step } from './engine';

function jsonList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(v=>String(v??'').trim()).filter(Boolean);
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v)?v.map(x=>String(x??'').trim()).filter(Boolean):[]; } catch { return []; }
}
export function updateTargetId(g:Graph,n:Step,data:Data): string {
  const source = trigger(g).source;
  if (n.target==='customer') return String(data.customerId || (source==='customer'?data.id:'') || '').trim();
  if (n.target==='lead') return source==='lead' ? String(data.id||'').trim() : '';
  return '';
}
export async function moveTask(env:any,n:Step,data:Data,run:Data) {
  const taskId=String(n.taskId?interpolate(String(n.taskId),data):data.id||data.entityId||'').trim();
  check(taskId,'Missing task ID for transition');
  const result=await transitionTask(prisma as any,{actionId:taskId,to:n.to,by:`workflow:${run.workflow}`,note:n.body||'Workflow transition'});
  check(result.ok,result.error||'Task transition rejected');
  await recordTransitionMeta(env,taskId,result.to);
  return {id:taskId,status:result.to,previous:result.from,entityType:'core_action',entityId:taskId};
}
export async function applyUpdate(env:any,g:Graph,n:Step,data:Data,run:Data) {
  const db = env.DB;
  check(Object.hasOwn(UPDATE_FIELDS,n.target),'Update target is not allowed');
  const fields = Object.entries(n.fields||{});
  check(fields.length>0 && fields.every(([k,v])=>UPDATE_FIELDS[n.target].includes(k)&&typeof v==='string'),'Only allow-listed fields can be filled');
  const targetId = updateTargetId(g,n,data);
  check(targetId,'Missing record for update');
  const values:Data = {};
  for (const [field,tpl] of fields) {
    const value = interpolate(String(tpl),data).trim();
    if (value) values[field] = value;
  }
  if (n.target==='customer') {
    const row = await db.prepare('SELECT id,contactPerson,phonesJson,emailsJson,notes FROM core_customer WHERE id=?').bind(targetId).first();
    check(row,'Customer not found');
    const patch:Data = {};
    const changed:string[] = [], kept:string[] = [];
    for (const [field,value] of Object.entries(values)) {
      if (field==='phone') { if (!jsonList(row.phonesJson).length) {patch.phones=[value];changed.push(field);} else kept.push(field); }
      else if (field==='email') { if (!jsonList(row.emailsJson).length) {patch.emails=[value];changed.push(field);} else kept.push(field); }
      else if (field==='contactPerson') { if (!String(row.contactPerson||'').trim()) {patch.contactPerson=value;changed.push(field);} else kept.push(field); }
      else if (field==='notes') { if (!String(row.notes||'').trim()) {patch.notes=value;changed.push(field);} else kept.push(field); }
    }
    if (!changed.length) return `Update skipped (already filled): ${kept.join(', ')}`;
    await updateCustomer(targetId,patch,{id:`workflow:${run.workflow}`,name:'Workflow'},true,'customer-edit',{
      note:`Workflow ${run.workflow} run ${run.id}`,
      meta:{workflow:run.workflow,run:run.id,node:n.id},
    });
    return `Filled customer: ${changed.join(', ')}${kept.length?`; kept existing: ${kept.join(', ')}`:''}`;
  }
  const row = await db.prepare('SELECT id,stage,contactName,contactPhone,contactEmail,clientCompany FROM core_lead WHERE id=?').bind(targetId).first();
  check(row,'Capture lead not found');
  check(String(row.stage||'')==='new','Only unattended (new) capture leads can be updated');
  const patch:Data = {};
  const changed:string[] = [], kept:string[] = [];
  const map:Record<string,string> = {contactPhone:'contactPhone',contactEmail:'contactEmail',contactName:'contactName',clientCompany:'clientCompany'};
  for (const [field,value] of Object.entries(values)) {
    if (!map[field]) continue;
    if (!String(row[map[field]]||'').trim()) {patch[field]=value;changed.push(field);} else kept.push(field);
  }
  if (!changed.length) return `Update skipped (already filled): ${kept.join(', ')}`;
  const result = await updateCaptureLead(db,targetId,patch);
  check(result.ok,result.error||'Capture update failed');
  return `Filled lead: ${changed.join(', ')}${kept.length?`; kept existing: ${kept.join(', ')}`:''}`;
}
