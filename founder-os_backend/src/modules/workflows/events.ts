import { AUDIT_CATALOG } from '../../shared/audit-catalog';
import { requireInput as check } from '../ap-flow/messaging/pure';
import type { Step } from './engine';

const prefixes:Record<string,string>={quotation:'quote.',order:'order.',customer:'customer.',enquiry:'enquiry.',work:'task.'};
// Task lifecycle producers write core_action_event; historical rows are also in core_log.
export const taskLifecycle=['opened','acknowledged','started','blocked','completed','reopened','cancelled','overdue'];
export const businessEvents:Record<string,string[]> = Object.fromEntries(Object.entries(prefixes).map(([source,prefix])=>[source,
  AUDIT_CATALOG.filter(e=>e.status==='covered'&&e.key.startsWith(prefix)).map(e=>e.key)]));
businessEvents.work=[...new Set([...businessEvents.work,...taskLifecycle.map(e=>'task.'+e)])];
// Cross-domain business events use the canonical core_log source projection.
// Only events with a verified producer in the audit catalogue are offered.
businessEvents.event=[...new Set(AUDIT_CATALOG.filter(e=>e.status==='covered'
  && e.domain!=='database'&&e.domain!=='api-access'
  && !Object.values(prefixes).some(p=>e.key.startsWith(p))
  && !e.key.startsWith('lms.')&&!e.key.startsWith('rule.')&&!e.key.startsWith('integration.')&&!e.key.startsWith('messaging.'))
  .map(e=>e.key))];
export const transitions=['ACKNOWLEDGED','IN_PROGRESS','BLOCKED','DONE','CANCELLED','OPEN'];
export function checkEvent(t:Step) {
  if(t.mode==='business') check(businessEvents[t.source]?.includes(t.eventType),'Select a business event for this CRM source');
  if(t.source==='event'||t.mode==='handover') check(t.source==='event'&&(t.mode==='handover'?!!t.ruleId:businessEvents.event.includes(t.eventType)),'Select a verified business event or use an imported event rule');
}
