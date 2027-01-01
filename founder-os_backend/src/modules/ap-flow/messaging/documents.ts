import { requireInput } from './pure';
import { facts, quoteSchedules, type Job } from './store';

// Quote snapshots are immutable, version-specific R2 objects. The usual quote
// renderer produces them when the quote is sent, not on each recurring send.
function key(row: any) {
  return `messaging/quotes/${encodeURIComponent(row.ref)}/${encodeURIComponent(row.updatedAt)}.pdf`;
}
function checkPdf(bytes: ArrayBuffer | null) {
  requireInput(bytes && bytes.byteLength <= 15000000 && new TextDecoder().decode(bytes.slice(0,5)) === '%PDF-', 'Missing or invalid PDF');
  return bytes;
}
export async function wantsPdf(db:any, schedules:{document:boolean;state:string}[]) {
  if(schedules.some(j=>j.document && !['complete','stopped'].includes(j.state))) return true;
  return !!await db.prepare(`SELECT 1 FROM hlp_workflow w JOIN hlp_workflow_version v ON v.workflow=w.id
    WHERE w.enabled=1 AND (v.revision=w.live OR EXISTS(SELECT 1 FROM hlp_workflow_run r WHERE r.workflow=w.id AND r.revision=v.revision AND r.state IN ('waiting','approval','held','paused')))
    AND EXISTS (SELECT 1 FROM json_each(v.graph,'$.nodes') WHERE json_extract(value,'$.kind')='trigger' AND json_extract(value,'$.source')='quotation')
    AND EXISTS (SELECT 1 FROM json_each(v.graph,'$.nodes') WHERE json_extract(value,'$.template.header_type')='DOCUMENT') LIMIT 1`).first();
}
export async function snapshot(env: any, id: string, form: FormData) {
  const row = await facts(env.DB,'quotation',id);
  requireInput(row.updatedAt === form.get('version'), 'Quote changed. Refresh before preparing its PDF.');
  requireInput(await wantsPdf(env.DB,await quoteSchedules(env.DB,id)), 'No quotation document rule');
  const file = form.get('file');
  requireInput(file instanceof Blob && file.type === 'application/pdf' && file.size <= 15000000, 'PDF required (15 MB maximum)');
  const bytes = checkPdf(await file.arrayBuffer());
  await env.ENQUIRY_FILES.put(key(row), bytes, { httpMetadata: { contentType:'application/pdf' } });
}
export async function snapshotReady(env: any, id: string) {
  return !!await env.ENQUIRY_FILES?.head(key(await facts(env.DB,'quotation',id)));
}

export async function documentBytes(env: any, job: Job, row: any) {
  if (job.kind === 'dispatch') {
    requireInput(row.kvKey && !row.invoiceId.startsWith('no-invoice:'), 'Awaiting dispatch invoice');
    return checkPdf(await env.CHAT_FILES.get(row.kvKey,'arrayBuffer'));
  }
  const obj = await env.ENQUIRY_FILES?.get(key(row));
  requireInput(obj, 'Awaiting current quotation PDF');
  return checkPdf(await obj.arrayBuffer());
}

// ap_flow accepts only an HTTPS URL for a DOCUMENT header. Use a separate
// expiring, unguessable file capability, never a quote ID or permanent invoice URL.
export async function mediaUrl(env: any, job: Job, row: any) {
  const token = `wa-${crypto.randomUUID()}`;
  const bytes = await documentBytes(env,job,row);
  await env.CHAT_FILES.put(`wa-media:${token}`,bytes,{ expirationTtl:900, metadata:{ expires:Date.now()+900000 } });
  const base = String(env.PUBLIC_ORIGIN || 'https://founder-os-worker.connect-bui2.workers.dev').replace(/\/$/,'');
  return `${base}/api/crm/files/${token}.pdf`;
}
export async function serveMedia(env: any, id: string) {
  const { value, metadata } = await env.CHAT_FILES.getWithMetadata(`wa-media:${id.slice(0,-4)}`, 'arrayBuffer');
  if (!value || !(metadata?.expires > Date.now())) return new Response(null,{status:404});
  return new Response(value,{headers:{ 'Content-Type':'application/pdf', 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff' }});
}
