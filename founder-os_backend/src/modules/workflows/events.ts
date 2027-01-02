import { AUDIT_CATALOG } from '../../shared/audit-catalog';
import { requireInput as check } from '../ap-flow/messaging/pure';
import type { Step } from './engine';

const prefixes:Record<string,string>={quotation:'quote.',order:'order.',customer:'customer.',enquiry:'enquiry.',work:'task.'};
// Task lifecycle producers write core_action_event; historical rows are also in core_log.
export const taskLifecycle=['opened','acknowledged','started','blocked','completed','reopened','cancelled'];
export const businessEvents:Record<string,string[]> = Object.fromEntries(Object.entries(prefixes).map(([source,prefix])=>[source,
  AUDIT_CATALOG.filter(e=>e.status==='covered'&&e.key.startsWith(prefix)).map(e=>e.key)]));
businessEvents.work=[...new Set([...businessEvents.work,...taskLifecycle.map(e=>'task.'+e)])];
export const transitions=['ACKNOWLEDGED','IN_PROGRESS','BLOCKED','DONE','CANCELLED','OPEN'];
export function checkEvent(t:Step) {
  if(t.mode==='business') check(businessEvents[t.source]?.includes(t.eventType),'Select a business event for this CRM source');
  if(t.source==='event'||t.mode==='handover') check(t.source==='event'&&t.mode==='handover'&&t.ruleId,'Use an imported event rule');
}
