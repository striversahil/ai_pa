// Maps ap_flow delivery status webhooks onto workflow action receipts.
// Unknown or unmatched receipts are ignored (never counted as delivered).
export async function recordWorkflowReceipt(db:any,eventType:string,payload:any):Promise<number> {
  const data = payload?.data && typeof payload.data==='object' ? payload.data : payload;
  if (!data || typeof data!=='object') return 0;
  const now = new Date().toISOString();
  if (eventType==='message.status_updated') {
    const wamid = String(data.wamid ?? data.message?.wamid ?? '').trim();
    if (!wamid) return 0;
    const status = String(data.status ?? '').toUpperCase();
    if (status==='DELIVERED') {
      const r = await db.prepare('UPDATE hlp_workflow_action SET deliveredAt=COALESCE(deliveredAt,?) WHERE receipt=?').bind(now,wamid).run();
      return Number(r?.meta?.changes||0);
    }
    if (status==='READ') {
      const r = await db.prepare('UPDATE hlp_workflow_action SET deliveredAt=COALESCE(deliveredAt,?), readAt=COALESCE(readAt,?) WHERE receipt=?').bind(now,now,wamid).run();
      return Number(r?.meta?.changes||0);
    }
    if (status==='FAILED') {
      const reason = String(data.error_message ?? data.error_code ?? 'Delivery failed').slice(0,300);
      const r = await db.prepare('UPDATE hlp_workflow_action SET failedAt=COALESCE(failedAt,?), failureReason=CASE WHEN failureReason=\'\' THEN ? ELSE failureReason END WHERE receipt=?')
        .bind(now,reason,wamid).run();
      return Number(r?.meta?.changes||0);
    }
    return 0;
  }
  if (eventType==='email.event') {
    const campaign = String(data.campaign_id ?? data.campaignId ?? '').trim();
    if (!campaign) return 0;
    const receipt = `email:${campaign}`;
    const type = String(data.type ?? '').toUpperCase();
    if (type==='DELIVERED' || type==='SENT') {
      if (type!=='DELIVERED') return 0;
      const r = await db.prepare('UPDATE hlp_workflow_action SET deliveredAt=COALESCE(deliveredAt,?) WHERE receipt=?').bind(now,receipt).run();
      return Number(r?.meta?.changes||0);
    }
    if (type==='READ' || type==='OPENED') {
      const r = await db.prepare('UPDATE hlp_workflow_action SET deliveredAt=COALESCE(deliveredAt,?), readAt=COALESCE(readAt,?) WHERE receipt=?').bind(now,now,receipt).run();
      return Number(r?.meta?.changes||0);
    }
    if (['FAILED','BOUNCED','COMPLAINED'].includes(type)) {
      const r = await db.prepare('UPDATE hlp_workflow_action SET failedAt=COALESCE(failedAt,?), failureReason=CASE WHEN failureReason=\'\' THEN ? ELSE failureReason END WHERE receipt=?')
        .bind(now,`Email ${type.toLowerCase()}`,receipt).run();
      return Number(r?.meta?.changes||0);
    }
  }
  return 0;
}
