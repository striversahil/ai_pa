// Workflow execution analytics + business conversion attribution.
// Conversions are read from linked CRM facts (quote accepted / order created)
// within a fixed window after the run started; no phone/time heuristics.
const WINDOW_DAYS = 30;
export async function analytics(db:any,workflowId='',days=30) {
  const d = Math.max(0,Math.min(365,Number(days)||30));
  const since = d===0 ? '1970-01-01T00:00:00.000Z' : new Date(Date.now()-d*86400000).toISOString();
  const wfs = (await db.prepare(`SELECT id,name,live FROM hlp_workflow WHERE (?='' OR id=?) ORDER BY name LIMIT 500`)
    .bind(workflowId,workflowId).all()).results as any[];
  const nowStamp = new Date().toISOString();
  const [runRows,actionRows,stepRows,daily,slaRows,escalationRows] = await Promise.all([
    db.prepare(`SELECT workflow,
        COUNT(*) runs,
        SUM(CASE WHEN state='complete' THEN 1 ELSE 0 END) complete,
        SUM(CASE WHEN state='stopped' THEN 1 ELSE 0 END) stopped,
        SUM(CASE WHEN state IN ('held','uncertain') THEN 1 ELSE 0 END) needsReview,
        SUM(CASE WHEN state IN ('waiting','approval') THEN 1 ELSE 0 END) active
      FROM hlp_workflow_run WHERE started>=? GROUP BY workflow`).bind(since).all(),
    db.prepare(`SELECT r.workflow,
        COUNT(*) sent,
        SUM(CASE WHEN a.deliveredAt IS NOT NULL THEN 1 ELSE 0 END) delivered,
        SUM(CASE WHEN a.readAt IS NOT NULL THEN 1 ELSE 0 END) read,
        SUM(CASE WHEN a.failedAt IS NOT NULL THEN 1 ELSE 0 END) failed
      FROM hlp_workflow_action a JOIN hlp_workflow_run r ON r.id=a.runId
      WHERE r.started>=? AND a.channel IN ('whatsapp','campaign','email') GROUP BY r.workflow`).bind(since).all(),
    db.prepare(`SELECT workflow,node,kind,outcome,COUNT(*) n FROM hlp_workflow_step
      WHERE enteredAt>=? GROUP BY workflow,node,kind,outcome ORDER BY n DESC LIMIT 400`).bind(since).all(),
    db.prepare(`SELECT date(datetime(started,'+330 minutes')) day, COUNT(*) runs,
        SUM(CASE WHEN state='complete' THEN 1 ELSE 0 END) complete
      FROM hlp_workflow_run WHERE started>=? GROUP BY day ORDER BY day LIMIT 120`).bind(since).all(),
    db.prepare(`SELECT r.workflow,
        COUNT(*) tracked,
        SUM(CASE WHEN r.state IN ('waiting','approval','paused') THEN 1 ELSE 0 END) open,
        SUM(CASE WHEN json_extract(r.vars,'$.__policy.due') IS NOT NULL AND json_extract(r.vars,'$.__policy.due')<>'' AND a.completedAt IS NOT NULL
          AND datetime(a.completedAt)<=datetime(json_extract(r.vars,'$.__policy.due')) THEN 1 ELSE 0 END) met,
        SUM(CASE WHEN json_extract(r.vars,'$.__policy.due') IS NOT NULL AND json_extract(r.vars,'$.__policy.due')<>'' AND (
          (a.completedAt IS NOT NULL AND datetime(a.completedAt)>datetime(json_extract(r.vars,'$.__policy.due')))
          OR (a.completedAt IS NULL AND coalesce(a.status,'') NOT IN ('CANCELLED','DONE')
            AND datetime(json_extract(r.vars,'$.__policy.due'))<?)
        ) THEN 1 ELSE 0 END) breached,
        SUM(CASE WHEN json_extract(r.vars,'$.__policy.ackDue') IS NOT NULL AND json_extract(r.vars,'$.__policy.ackDue')<>''
          AND datetime(json_extract(r.vars,'$.__policy.ackDue'))<datetime(?)
          AND NOT EXISTS (
          SELECT 1 FROM core_action_event e WHERE e.actionId=r.ref AND e.eventType='acknowledged'
          AND datetime(e.createdAt)<=datetime(json_extract(r.vars,'$.__policy.ackDue'))) THEN 1 ELSE 0 END) missedAck,
        SUM(CASE WHEN json_extract(r.vars,'$.__policy.ackDue') IS NOT NULL AND json_extract(r.vars,'$.__policy.ackDue')<>'' AND EXISTS (
          SELECT 1 FROM core_action_event e WHERE e.actionId=r.ref AND e.eventType='acknowledged'
          AND datetime(e.createdAt)<=datetime(json_extract(r.vars,'$.__policy.ackDue'))) THEN 1 ELSE 0 END) ackMet,
        AVG(CASE WHEN a.completedAt IS NOT NULL AND json_extract(r.vars,'$.__policy.due') IS NOT NULL AND json_extract(r.vars,'$.__policy.due')<>''
          THEN (julianday(a.completedAt)-julianday(r.started))*24 END) avgHours,
        SUM(CASE WHEN json_extract(r.vars,'$.__policy.ackDue') IS NOT NULL AND json_extract(r.vars,'$.__policy.ackDue')<>''
          AND EXISTS(SELECT 1 FROM core_action_event e WHERE e.actionId=r.ref AND e.eventType='acknowledged') THEN 1 ELSE 0 END) ackTracked
      FROM hlp_workflow_run r LEFT JOIN core_action a ON a.id=r.ref
      WHERE r.started>=? AND json_extract(r.vars,'$.__policy') IS NOT NULL
      GROUP BY r.workflow`).bind(nowStamp,nowStamp,since).all(),
    db.prepare(`SELECT workflow, COUNT(*) escalations,
        SUM(CASE WHEN resolved<>'' THEN 1 ELSE 0 END) resolved
      FROM hlp_workflow_intervention WHERE opened>=? GROUP BY workflow`).bind(since).all(),
  ]);
  const byRun = new Map(runRows.results.map((r:any)=>[r.workflow,r]));
  const byAction = new Map(actionRows.results.map((r:any)=>[r.workflow,r]));
  const bySla = new Map(slaRows.results.map((r:any)=>[r.workflow,r]));
  const byEscalation = new Map(escalationRows.results.map((r:any)=>[r.workflow,r]));
  const nodesBy = new Map<string,any[]>();
  for (const row of stepRows.results) {
    if (!nodesBy.has(row.workflow)) nodesBy.set(row.workflow,[]);
    const list = nodesBy.get(row.workflow)!;
    if (list.length<24) list.push(row);
  }
  const sources = new Map<string,string>();
  if (wfs.length) {
    for (const w of wfs) {
      const v = await db.prepare('SELECT graph FROM hlp_workflow_version WHERE workflow=? AND revision=?').bind(w.id,w.live).first();
      if (!v) continue;
      try {
        const g = JSON.parse(v.graph);
        const t = g.nodes.find((n:any)=>n.kind==='trigger');
        if (t?.source) sources.set(w.id,t.source);
      } catch { /* ignore invalid snapshot */ }
    }
  }
  async function conversion(workflow:string,source:string) {
    let row:any = null;
    try {
      if (source==='quotation') row = await db.prepare(`SELECT COUNT(DISTINCT r.id) converted, COALESCE(SUM(q.total),0) value
        FROM hlp_workflow_run r JOIN core_quote q ON q.id=r.ref
        WHERE r.workflow=? AND r.started>=? AND q.acceptedAt IS NOT NULL
          AND datetime(q.acceptedAt)>=datetime(r.started)
          AND datetime(q.acceptedAt)<=datetime(r.started,'+' || ? || ' days')`).bind(workflow,since,WINDOW_DAYS).first();
      else if (source==='enquiry') row = await db.prepare(`SELECT COUNT(DISTINCT r.id) converted, COALESCE(SUM(q.total),0) value
        FROM hlp_workflow_run r JOIN core_quote q ON q.enquiryId=r.ref
        WHERE r.workflow=? AND r.started>=? AND q.acceptedAt IS NOT NULL
          AND datetime(q.acceptedAt)>=datetime(r.started)
          AND datetime(q.acceptedAt)<=datetime(r.started,'+' || ? || ' days')`).bind(workflow,since,WINDOW_DAYS).first();
      else if (source==='customer') row = await db.prepare(`SELECT COUNT(DISTINCT r.id) converted, COALESCE(SUM(o.value),0) value
        FROM hlp_workflow_run r JOIN CrmSalesOrder o ON o.customerId=r.ref
        WHERE r.workflow=? AND r.started>=? AND datetime(o.createdAt)>=datetime(r.started)
          AND datetime(o.createdAt)<=datetime(r.started,'+' || ? || ' days')`).bind(workflow,since,WINDOW_DAYS).first();
    } catch { row = null; }
    return {converted:Number(row?.converted||0),value:Number(row?.value||0)};
  }
  const workflows:any[] = [];
  for (const w of wfs) {
    const source = sources.get(w.id) || '';
    const c = await conversion(w.id,source);
    const r:any = byRun.get(w.id) || {}, a:any = byAction.get(w.id) || {};
    const s:any = bySla.get(w.id) || {}, e:any = byEscalation.get(w.id) || {};
    workflows.push({
      id:w.id,name:w.name,source,runs:Number(r.runs||0),complete:Number(r.complete||0),stopped:Number(r.stopped||0),
      needsReview:Number(r.needsReview||0),active:Number(r.active||0),sent:Number(a.sent||0),
      delivered:Number(a.delivered||0),read:Number(a.read||0),failed:Number(a.failed||0),
      converted:c.converted,value:c.value,nodes:nodesBy.get(w.id)||[],
      sla:{tracked:Number(s.tracked||0),open:Number(s.open||0),met:Number(s.met||0),breached:Number(s.breached||0),
        missedAck:Number(s.missedAck||0),ackMet:Number(s.ackMet||0),escalations:Number(e.escalations||0),
        resolved:Number(e.resolved||0),avgHours:Number(s.avgHours||0)},
    });
  }
  return {days:d,attributionWindowDays:WINDOW_DAYS,workflows,daily:daily.results};
}
