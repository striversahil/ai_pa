import { call } from '../../integrations/gateway';
import { resourceId, type ApflowClient } from '../../integrations/gateway/adapters/ap-flow';
import { kolkataDayString } from '../../../shared/ist-time';
import { record } from './audit';
import { destination, fields, kindOf, render, requireInput, ruleConfig, templateView, type Kind } from './pure';
import { facts, publish, rules } from './store';

export function values(row: any): Record<string, string> {
  return { client:row.client, contact:row.contact, quoteNo:row.quoteNo, orderNo:row.orderNo,
    date:row.day || kolkataDayString(new Date(row.stamp)), invoiceFile:row.invoiceFile, salesperson:row.salesperson,
    total:Number(row.total).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}) };
}
export async function catalog(db: any, instanceKey: string) {
  const base = { rules:await rules(db), fields };
  if (!instanceKey) return { ...base, templates:[] };
  const client = await call<ApflowClient>('ap_flow',{instanceKey});
  const { templates } = await client.request('GET','whatsapp/templates');
  return { ...base, templates:templates.map(templateView) };
}

export async function approved(client: ApflowClient, id: string) {
  const { template } = await client.request('GET',`whatsapp/templates/${resourceId(id)}`);
  requireInput(template?.id === id && template.status === 'APPROVED','Template is not approved');
  return templateView(template);
}
async function consent(db: any, actor: string, jobId: string, evidence: string) {
  const job = await db.prepare('SELECT phone,kind FROM hlp_apflow_job WHERE id=?').bind(jobId).first();
  requireInput(job?.phone,'Missing recipient');
  const now = new Date().toISOString();
  const proof = String(evidence || '').trim();
  requireInput(!proof || (proof.length >= 8 && proof.length <= 500), 'Record the date and source of consent');
  const update = db.prepare(`INSERT INTO hlp_apflow_consent(phone,kind,evidence,updatedAt) VALUES(?,?,?,?)
    ON CONFLICT(phone,kind) DO UPDATE SET evidence=excluded.evidence,updatedAt=excluded.updatedAt`)
    .bind(job.phone,job.kind,proof,now);
  const jobs = proof ? db.prepare(`UPDATE hlp_apflow_job SET state='scheduled',reason='',updatedAt=?
    WHERE phone=? AND kind=? AND state='held' AND reason='Consent required'`) :
    db.prepare(`UPDATE hlp_apflow_job SET state='held',reason='Consent required',updatedAt=?
    WHERE phone=? AND kind=? AND state='scheduled'`);
  await record(db,actor,jobId,proof ? 'consent granted' : 'consent revoked',[update,jobs.bind(now,job.phone,job.kind)]);
}
export async function adminAction(db: any, actor: string, input: any) {
  const { action, instanceKey, jobId } = input;
  if (action === 'consent') {
    await consent(db,actor,jobId,input.evidence);
    return { message:'Consent updated for this recipient and purpose.' };
  }
  if (action === 'retry' || action === 'pauseJob') {
    const retry = action === 'retry';
    const changed = await record(db, actor, jobId,action,[db.prepare(`UPDATE hlp_apflow_job SET state=?,updatedAt=?,reason=''
      WHERE id=? AND state IN ${retry ? "('held','paused')" : "('scheduled','held')"}`)
      .bind(retry ? 'scheduled' : 'paused',new Date().toISOString(),jobId)]);
    requireInput(changed,'Schedule already changed');
    return {message:retry ? 'Requeued for validation.' : 'Schedule paused.'};
  }
  if (action === 'pause') {
    const kind = kindOf(input.kind);
    await record(db,actor,kind,'pause',[db.prepare('UPDATE hlp_apflow_rule SET enabled=0,version=? WHERE kind=?').bind(crypto.randomUUID(),kind)]);
    return { message:'Automation paused. No sends until reactivated.' };
  }
  requireInput(instanceKey,'Select an account');
  const client = await call<ApflowClient>('ap_flow',{instanceKey});
  if (action === 'sync' || action === 'create' || action === 'submit') {
    const path = action === 'sync' ? '/sync' : action === 'submit' ? `/${resourceId(input.templateId)}/submit` : '';
    const { name, language, category, body_text, footer_text, header_type, header_media_url, samples } = input;
    const body = action === 'create' ? { name, language, category, body_text, footer_text, header_type, header_media_url, samples, submit:false } : {};
    await client.request('POST',`whatsapp/templates${path}`,{ body });
    return {message:action === 'sync' ? 'Templates synchronized.' : action === 'create' ? 'Draft saved.' : 'Submitted to Meta.'};
  }
  const kind = kindOf(input.kind);
  const config = ruleConfig(kind,await approved(client,input.templateId),input);
  if (action === 'preview') {
    const row = await facts(db,kind,input.ref);
    return { ...render(config,values(row)), phone:destination(row.contactPhone), label:row.label,
      attachment:config.template.header_type === 'DOCUMENT' ? (kind === 'dispatch' ? row.invoiceFile || 'Invoice missing' : `${row.quoteNo}.pdf`) : '' };
  }
  requireInput(action === 'publish','Invalid action');
  const { scopes } = await client.ping();
  requireInput(scopes.includes('whatsapp:send') || scopes.includes('admin'),'Grant whatsapp:send before activation');
  await publish(db,actor,kind,instanceKey,config,true);
  return {message:'Published. Eligible new events will enrol automatically.'};
}

export async function stopOnReply(db: any, phone: string, at: string) {
  const number = destination(phone);
  if (!number) return;
  await db.prepare(`UPDATE hlp_apflow_job SET state='stopped',reason='Customer replied',updatedAt=?
    WHERE kind='followup' AND phone=? AND state IN ('scheduled','held','paused')
    AND ref IN (SELECT id FROM core_quote WHERE julianday(sentAt)<julianday(?))`)
    .bind(new Date().toISOString(),number,at).run();
}
