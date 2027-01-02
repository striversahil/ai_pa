// Curated workflow starters, with the SLA policy library kept as data so the
// builder, library and tests all read the same definitions. Timings remain
// editable drafts until the business owner approves them.
import type { Data, Graph, Step } from './engine';

export interface WorkflowTemplate {
  key: string; name: string; description: string; category: 'sla'|'sales'|'procurement'|'notification'|'task';
  graph: Graph;
  /** The source record names nobody to notify, so the library asks first. */
  ask?: boolean;
}

const t=(source:string,mode:string,extra:Data={}):Step=>({id:'start',kind:'trigger',x:0,y:0,source,mode,...extra} as Step);
function chain(name:string,category:WorkflowTemplate['category'],description:string,start:Step,steps:Data[]=[]):WorkflowTemplate {
  const all:Step[]=[start,...steps.map((s,i)=>({x:(i+1)*240,y:0,...s} as unknown as Step))];
  const end:Step={id:'end',kind:'stop',x:(steps.length+1)*240,y:0} as Step;
  if(!all.at(-1)!.kind?.includes('stop')) all.push(end);
  const edges=all.slice(1).map((n,i)=>({from:all[i].id,port:'next',to:n.id}));
  return {key:name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''),name,category,description,graph:{name,account:'',nodes:all,edges},...(all.some(n=>n.recipient==='explicit')?{ask:true}:{})};
}
function sla(name:string,description:string,patch:Data={},trigger:Data={}):WorkflowTemplate {
  const step:Data={id:'sla',kind:'sla',x:250,y:0,label:'Task SLA',minutes:0,before:30,after:15,
    reminder:'Due soon: {{title}} at {{dueAt}}',breach:'Overdue: {{title}}',escalation:'Escalation: {{title}} · {{assigneeId}}',
    clock:'continuous',open:'09:00',close:'18:00',ackMinutes:0,ackBody:'Not acknowledged: {{title}}',
    headAfter:0,head:'Head escalation: {{title}}',pauseBlocked:false,resetAssignment:false,reopen:false,...patch};
  return chain(name,'sla',description,t('work',trigger.mode||'created',{once:true,rules:[{field:'dueAt',op:'present'}],...trigger}),[step]);
}
export function slaTemplates():WorkflowTemplate[] {
  return [
    sla('Basic task deadline','Remind before a task is due, then record the breach and notify the assignee.'),
    sla('Acknowledgement SLA','Require the assignee to acknowledge responsibility within the configured window.',{ackMinutes:15,ackBody:'Acknowledge this task: {{title}}'}),
    sla('Completion SLA','Give the assignee a completion window and escalate when the deadline passes.',{minutes:240,after:15}),
    sla('High-priority task','Shorter reminder and faster management intervention for urgent work.',{before:5,after:5,headAfter:30}),
    chain('Quotation follow-up','sales','Follow up sent quotations and flag missed ownership.',t('quotation','business',{eventType:'quote.sent'}),[
      {id:'wait',kind:'wait',x:240,y:0,label:'Follow-up window',amount:3,unit:'days'},
      {id:'notify',kind:'notify',x:480,y:0,label:'Notify salesperson',recipient:'salesperson',body:'Follow up quotation {{number}} for {{client}}'},
    ]),
    chain('Procurement sourcing','procurement','Ensure sourcing requests receive rates before the response window closes.',t('enquiry','business',{eventType:'enquiry.sent_for_rates'}),[
      {id:'notify',kind:'notify',x:240,y:0,label:'Request rates',recipient:'explicit',employee:'',body:'Collect rates for enquiry {{number}} — {{client}}'},
    ]),
    chain('Customer response','sales','Acknowledge and respond to new customer activity promptly.',t('customer','created'),[
      {id:'notify',kind:'notify',x:240,y:0,label:'Respond to customer',recipient:'explicit',employee:'',body:'Respond to customer {{client}}'},
    ]),
    chain('Dispatch commitment','sla','Monitor committed dispatch dates and escalate delays.',t('order','business',{eventType:'order.scheduled',once:true,rules:[{field:'id',op:'present'}]}),[
      {id:'sla',kind:'wait',x:240,y:0,label:'Dispatch window',amount:1,unit:'days'},
      {id:'notify',kind:'notify',x:480,y:0,label:'Notify dispatch owner',recipient:'explicit',employee:'',body:'Dispatch commitment due: {{number}} · {{client}}'},
    ]),
    chain('Approval pending','notification','Escalate approvals that remain unanswered.',t('work','business',{eventType:'task.opened'}),[
      {id:'wait',kind:'wait',x:240,y:0,label:'Approval window',amount:1,unit:'days'},
      {id:'notify',kind:'notify',x:480,y:0,label:'Escalate approval',recipient:'manager',body:'Approval pending for {{title}}'},
    ]),
    chain('Overdue payment follow-up','sales','Create a collection responsibility when a balance becomes overdue.',t('payments','schedule',{times:'10:00',days:'1',onlyDue:true}),[
      {id:'notify',kind:'notify',x:240,y:0,label:'Collection follow-up',recipient:'explicit',employee:'',body:'Payment overdue for {{client}} · {{overdueAmount}}'},
    ]),
    chain('Inactive task','notification','Detect tasks with no movement and prompt the responsible owner.',t('work','schedule',{times:'10:00',days:'1'}),[
      {id:'notify',kind:'notify',x:240,y:0,label:'Prompt owner',recipient:'assignee',body:'Task needs progress: {{title}}'},
    ]),
    chain('Department queue','notification','Escalate unclaimed work in a department queue.',t('work','business',{eventType:'task.overdue'}),[
      {id:'notify',kind:'notify',x:240,y:0,label:'Escalate queue item',recipient:'manager',body:'Unclaimed or overdue task: {{title}}'},
    ]),
    chain('Daily overdue digest','notification','Consolidate overdue responsibilities in one daily digest.',t('work','schedule',{times:'09:00',days:'12345'}),[
      {id:'notify',kind:'notify',x:240,y:0,label:'Daily digest',recipient:'manager',body:'Overdue task digest: {{title}}'},
    ]),
  ];
}
