import { bindGatewayContext, call } from '../../integrations/gateway';
import { isolated, type ApflowClient } from '../../integrations/gateway/adapters/ap-flow';
import { record } from './audit';
import { mediaUrl } from './documents';
import { afterDays, destination, render, requireInput } from './pure';
import { approved, values } from './service';
import { eligible, enrol, facts, rules, type Job, type Rule } from './store';

const consent = `EXISTS(SELECT 1 FROM hlp_apflow_consent c WHERE c.phone=hlp_apflow_job.phone AND c.kind=hlp_apflow_job.kind AND c.evidence<>'')`;

export async function deliver(env: any, job: Job, rule: Rule, now: Date) {
  const db = env.DB;
  const config = rule.config;
  let started = false;
  let version = job.updatedAt;
  const finish = async (state: string, reason: string, messageId = '', due = job.due) => {
    const statement = db.prepare(`UPDATE hlp_apflow_job SET state=?,reason=?,lastMessage=COALESCE(NULLIF(?,''),lastMessage),
      sent=sent+?,due=?,updatedAt=? WHERE id=? AND updatedAt=? AND state=?`)
      .bind(state,reason,messageId,messageId ? 1 : 0,due,new Date().toISOString(),job.id,version,started ? 'sending' : 'scheduled');
    await record(db,'',job.id,messageId ? 'submitted' : state,[statement],{ reason,messageId,template:config.template.id,occurrence:job.sent+1 });
  };
  try {
    const row = await facts(db,job.kind,job.ref);
    if (job.sent >= config.limit || !eligible(rule,row)) return finish('stopped','Rule no longer applies');
    requireInput(job.phone && destination(row.contactPhone) === job.phone,'Missing or changed phone');
    const granted = await db.prepare(`SELECT 1 FROM hlp_apflow_job WHERE id=? AND ${consent}`).bind(job.id).first();
    requireInput(granted,'Consent required');
    const { params } = render(config,values(row));
    const client = await call<ApflowClient>('ap_flow',{instanceKey:rule.instanceKey});
    const template = await approved(client,config.template.id);
    const sameTemplate = template.id === config.template.id && template.status === 'APPROVED'
      && template.name === config.template.name && template.language === config.template.language
      && template.header_type === config.template.header_type && template.body_text === config.template.body_text
      && (template.header_text || '') === (config.template.header_text || '')
      && (template.footer_text || '') === (config.template.footer_text || '');
    requireInput(sameTemplate,'Template changed; review and republish');
    const window = await client.request('GET','whatsapp/window',{query:{phone:`+${job.phone}`}});
    if (window.opted_out !== false) return finish('stopped','Recipient opted out or unavailable');
    requireInput(destination(window.phone) === job.phone,'Recipient mismatch');
    const url = template.header_type === 'DOCUMENT' ? await mediaUrl(env,job,row) : undefined;
    const latest = await facts(db,job.kind,job.ref);
    requireInput(JSON.stringify(latest) === JSON.stringify(row),'Transaction changed during preparation');
    const stamp = new Date().toISOString();
    const claim = await db.prepare(`UPDATE hlp_apflow_job SET state='sending',updatedAt=?
      WHERE id=? AND state='scheduled' AND updatedAt=? AND sent=? AND due<=? AND ${consent}
      AND EXISTS(SELECT 1 FROM hlp_apflow_rule r WHERE r.kind=hlp_apflow_job.kind AND r.enabled=1 AND r.version=?)`)
      .bind(stamp,job.id,version,job.sent,now.toISOString(),rule.version).run();
    if (!claim.meta.changes) return;
    started = true; version = stamp;
    const result = await client.whatsapp.sendTemplate({ to:`+${job.phone}`,templateId:template.id,params,mediaUrl:url },`fos-${job.id}-${job.sent}`);
    requireInput(result.wamid,'Missing message receipt');
    const repeat = job.cadence > 0 && job.sent+1 < config.limit;
    const time = job.custom ? new Date(Date.parse(job.due)+330*60000).toISOString().slice(11,16) : config.time;
    await finish(repeat ? 'scheduled' : 'complete','',result.wamid,repeat ? afterDays(now,job.cadence,time) : job.due);
  } catch (e: any) {
    // A network timeout after submission is ambiguous. Never send it again automatically.
    const reason = started ? 'Check Global Inbox before taking further action' : e.status ? e.message : 'Preparation failed';
    await finish(started ? 'uncertain' : reason === 'Transaction is no longer active' ? 'stopped' : 'held',reason);
  }
}

export async function processMessaging(env: any, now: Date) {
  if (isolated(env)) return 0;
  const db = env.DB;
  bindGatewayContext({ db,env });
  const active = (await rules(db)).filter(r => r.enabled);
  if (!active.length) return 0;
  let changed = 0;
  for (const rule of active) changed += await enrol(db,rule,now);
  await db.prepare(`UPDATE hlp_apflow_job SET state='uncertain',reason='Check Global Inbox: interrupted send'
    WHERE state='sending' AND updatedAt<?`).bind(new Date(now.getTime()-600000).toISOString()).run();
  const due = await db.prepare(`SELECT j.* FROM hlp_apflow_job j JOIN hlp_apflow_rule r ON j.kind=r.kind
    WHERE j.state='scheduled' AND j.due<=? AND r.enabled=1 ORDER BY j.due LIMIT 8`).bind(now.toISOString()).all();
  for (const job of due.results) {
    const rule = active.find(r => r.kind === job.kind);
    if (rule) { await deliver(env,job,rule,now); changed += 1; }
  }
  return changed;
}
