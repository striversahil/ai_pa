import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,FRONTEND_SRC,bundleWorkerToFile,bundleToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const mod=await import(await bundleWorkerToFile([
  ['operate,readPlatform','modules/workflows/platform.ts'],['processWorkflows','modules/workflows/runner.ts'],
  ['command','modules/workflows/service.ts'],['notifyOnce','modules/workflows/delivery.ts'],
  ['routeOps,migrateRule,inboundAlert,overdueDigest','modules/workflows/ops.ts'],['applyRuleActions','modules/ops/outcomes.ts'],
  ['getRuleForEdit','modules/ops/api.ts'],['initD1,prisma','shared/prisma-d1.ts'],['sweepOverdue','modules/ops/overdue.ts'],
  ['kinds,portList','modules/workflows/engine.ts'],
]));
const ui=await import(bundleToFile(join(FRONTEND_SRC,'integrations/workflows.ts'),{alias:{'@':FRONTEND_SRC}}));
const root={user:{id:'root'},roles:[],isRoot:true};
const user=role=>({user:{id:'member'},roles:[role],isRoot:false});
const req={page:1,limit:50,offset:0,q:''};
const at=min=>new Date(Date.parse('2027-01-04T05:00:00Z')+60000*min);
function setup(){
  const {sql,db}=sqliteD1(['core_log','core_quote','core_action','core_action_event','core_customer','core_notification',
    'core_domain_event','HumanResourcesMember','HumanResourcesSalaryTemplate','HumanResourcesShift','auth_user','auth_role',
    'hlp_event_rule','hlp_event_rule_action','hlp_ingested_data','auth_user_role','hlp_task_metadata']);
  for(const file of ['0305_apflow_workflows','0306_workflow_advanced','0308_workflow_platform','0309_workflow_operations','0310_workflow_enterprise'])
    sql.exec(readFileSync(join(BACKEND_DIR,'migrations',file+'.sql'),'utf8'));
  const batch=db.batch;
  db.batch=items=>items.every(s=>s.q.startsWith('SELECT'))?Promise.all(items.map(s=>s.all())):batch(items);
  const env={DB:db};mod.initD1(env);
  for(const id of ['manager','employee']) insertRow(sql,'HumanResourcesMember',{id,name:id,active:1,deleted:0});
  return {sql,db,env};
}
async function publish(env,graph) {
  const saved=await mod.command(env,'root',{action:'save',graph},at(0));
  await mod.command(env,'root',{action:'publish',...saved},at(0));
  return saved;
}
test('node ports match the editor and single-step tests stop before downstream errors',async()=>{
  assert.deepEqual(Object.keys(ui.labels).sort(),[...mod.kinds].sort());
  for(const k of mod.kinds)assert.deepEqual(ui.ports(k),mod.portList(k));
  const nodes=[['trigger',{source:'quotation',mode:'manual'}],['search',{source:'customer',limit:2}],
    ['search',{source:'customer',limit:2}],['merge',{mode:'match',left:'nodes.n1.records',right:'nodes.n2.records',field:'id'}],
    ['set_output',{outputs:[{name:'x',value:'{{missing}}'}]}],['stop',{}]].map(([kind,c],i)=>({...c,id:`n${i}`,kind,x:i,y:0}));
  const graph={name:'Merge',account:'',nodes,edges:nodes.slice(1).map((n,i)=>({from:nodes[i].id,to:n.id,port:'next'}))};
  const input={action:'test',graph,sample:{records:{n1:[{id:'same',name:'Left'},{id:'ignored'}],n2:[{id:'same',name:'Right'}]}}};
  const result=await mod.command({},'root',{...input,testNode:true,previewNode:'n3'});
  assert.equal(result.output.count,1);assert.equal(result.output.records[0].right.name,'Right');
  assert.equal(result.input.nodes.n1.count,2);assert.equal(result.sends,0);
  await assert.rejects(mod.command({},'root',input),/Missing field/);
  const {env,sql}=setup();
  insertRow(sql,'core_customer',{id:'same',displayName:'Example',phonesJson:'[]',emailsJson:'[]'});
  insertRow(sql,'core_quote',{id:'q',quoteNo:'Q'});
  graph.nodes[4].outputs[0].value='{{nodes.n3.records.0.right.client}}';
  const saved=await publish(env,graph);
  await mod.command(env,'root',{action:'manual',...saved,ref:'q'},at(0));
  await mod.processWorkflows(env,at(0));
  const run=sql.prepare('SELECT * FROM hlp_workflow_run').get();
  assert.equal(run.state,'complete',run.reason);
  assert.match(JSON.parse(run.trace).find(t=>t.kind==='set_output').output,/Example/);
});
test('SLA clock persists, honors completion, reserves reminders once and escalates to manager',async()=>{
  const {env,sql}=setup(),g=ui.starters('').at(-1);
  Object.assign(g.nodes[0],{mode:'manual',once:false});
  g.nodes[1].employee='manager';
  const saved=await publish(env,g);
  for(const id of ['open','closed']){
    insertRow(sql,'core_action',{id,category:'follow',title:'Call '+id,assigneeId:'employee',dueAt:at(60).toISOString(),status:'OPEN'});
    await mod.command(env,'root',{...saved,action:'manual',ref:id},at(0));
  }
  const tick=m=>mod.processWorkflows(env,at(m));
  await tick(0);
  assert.equal(sql.prepare('SELECT due FROM hlp_workflow_run').get().due,at(30).toISOString());
  sql.exec("UPDATE core_action SET status='DONE' WHERE id='closed'");
  await tick(29);assert.equal(sql.prepare('SELECT COUNT(*) n FROM core_notification').get().n,0);
  await tick(30);
  // A new enrollment for the same task can't redeliver its reminder.
  await mod.command(env,'root',{...saved,action:'manual',ref:'open'},at(30));
  await tick(30);await tick(60);await tick(75);
  assert.deepEqual(sql.prepare('SELECT * FROM core_notification ORDER BY rowid').all().map(r=>[r.title,r.employeeId,r.actionId]),
    [['SLA reminder','employee','open'],['SLA breach','employee','open'],['SLA escalation','manager','open']]);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM hlp_workflow_run WHERE state='complete'").get().n,3);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM hlp_workflow_delivery WHERE state='sent'").get().n,3);
});
test('created task enrollment follows an earlier deadline, postponement and cancellation between wakes',async()=>{
  const {sql,env}=setup(),graph=ui.starters('').at(-1);
  graph.nodes[1].employee='manager';
  await publish(env,graph);
  insertRow(sql,'core_action',{id:'t',title:'Review',assigneeId:'employee',dueAt:at(240).toISOString(),status:'OPEN'});
  const ref=sql.prepare("SELECT rowid FROM core_action WHERE id='t'").get().rowid;
  insertRow(sql,'core_log',{id:'task-created',domain:'database',entityType:'core_action',entityId:`row:${ref}`,action:'created',createdAt:at(0).toISOString()});
  const tick=m=>mod.processWorkflows(env,at(m));
  const run=()=>sql.prepare('SELECT * FROM hlp_workflow_run').get();
  await tick(0);assert.equal(run().due,at(210).toISOString());
  sql.prepare('UPDATE core_action SET dueAt=?').run(at(60).toISOString());
  await tick(5);assert.equal(run().due,at(30).toISOString());
  sql.prepare('UPDATE core_action SET dueAt=?').run(at(90).toISOString());
  await tick(30);assert.equal(run().due,at(60).toISOString());
  sql.exec("UPDATE core_action SET status='CANCELLED'");
  await tick(31);assert.equal(run().state,'complete');
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM core_notification').get().n,0);
});
test('retry resumes the failed step on its pinned graph instead of replaying earlier nodes',async()=>{
  const {env,sql}=setup(),g=ui.starters('')[10];
  g.nodes[2].employee='employee';
  insertRow(sql,'core_quote',{id:'q',quoteNo:'Q',createdAt:at(0).toISOString(),customerId:'unknown'});
  const saved=await publish(env,g);
  await mod.command(env,'root',{action:'manual',...saved,ref:'q'},at(0));
  await mod.processWorkflows(env,at(0));
  const run=sql.prepare('SELECT * FROM hlp_workflow_run').get();
  assert.equal(run.node,'n1');assert.equal(run.state,'held');
  assert.equal(JSON.parse(run.trace).at(-1).outcome,'held');
  await mod.command(env,'root',{action:'save',...saved,graph:ui.starters('')[0]});
  await mod.command(env,'root',{action:'retry',id:run.id},at(1));await mod.processWorkflows(env,at(1));
  const retried=sql.prepare('SELECT * FROM hlp_workflow_run').get();
  assert.equal(retried.revision,1);
  assert.deepEqual(JSON.parse(retried.trace).map(x=>x.id),['start','n0','n1','n1']);
});
test('role grants constrain listings, versions, publishing, editing, running and CRM reads independently',async()=>{
  const {env,sql}=setup(),graph=ui.starters('')[0];graph.nodes[0].mode='manual';
  insertRow(sql,'auth_user',{id:'root',name:'Owner',email:'owner@example.test',isRoot:1});
  const saved=await mod.operate(env,root,{action:'save',graph});
  const hidden=await mod.operate(env,root,{action:'save',graph});
  const grants={reader:['view'],editor:['view','edit'],publisher:['view','publish'],operator:['view','run']};
  for(const key of Object.keys(grants)) insertRow(sql,'auth_role',{key,label:key});
  const organize={action:'organize',id:saved.id,folder:'West',labels:['Retail'],ownerId:'root',accessVersion:0,grants};
  await mod.operate(env,root,organize);
  const list=await mod.readPlatform(env,user('reader'),{kind:'flows',folder:'West',label:'Retail'},req);
  assert.equal(list.total,1);assert.equal(list.rows[0].grants,undefined);
  assert.equal((await mod.readPlatform(env,user('other'),{kind:'flows'},req)).total,0);
  await assert.rejects(mod.readPlatform(env,user('reader'),{kind:'detail',id:hidden.id},req),/denied/);
  await assert.rejects(mod.readPlatform(env,user('editor'),{kind:'records',source:'quotation'},req),/denied/);
  await assert.rejects(mod.operate(env,user('editor'),{action:'test',...saved,graph,ref:'q'}),/denied/);
  await assert.rejects(mod.operate(env,user('reader'),{action:'save',...saved,graph}),/denied/);
  await assert.rejects(mod.operate(env,user('publisher'),organize),/denied/);
  const next=await mod.operate(env,user('editor'),{action:'save',...saved,graph});
  await assert.rejects(mod.operate(env,user('editor'),{action:'publish',...next}),/denied/);
  await mod.operate(env,user('publisher'),{action:'publish',...next});
  await assert.rejects(mod.operate(env,user('publisher'),{action:'manual',...next,ref:'q'}),/denied/);
  await mod.operate(env,user('operator'),{action:'manual',...next,ref:'q'});
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM hlp_workflow_run').get().n,1);
  await assert.rejects(mod.operate(env,root,{action:'save',...next,graph:{...graph,account:'secret'}}),/denied/);
  await mod.operate(env,root,{...organize,accessVersion:1,grants:{}});
  await assert.rejects(mod.operate(env,user('operator'),{action:'manual',...next,ref:'q2'}),/denied/);
  assert.equal((await mod.readPlatform(env,user('reader'),{kind:'runs'},req)).total,0);
});
test('Ops migration gates cutover on seven distinct matching days, honors version drift and reserves once',async()=>{
  const {db,env,sql}=setup();
  insertRow(sql,'hlp_event_rule',{id:'rule',version:1,eventType:'task.overdue',name:'Alert',conditionJson:'{}',enabled:1});
  insertRow(sql,'hlp_event_rule_action',{id:'a',ruleId:'rule',kind:'notify',ord:0,paramsJson:'{"employeeIds":["employee"],"title":"Original"}'});
  const rule=await mod.getRuleForEdit(db,'rule'),params={id:'rule',version:1};
  const act=(action,revision,days,extra={})=>mod.migrateRule(env,'root',{...params,action,revision,...extra},at(1440*days));
  await act('shadow',0,0);
  const event={eventType:rule.eventType,entityId:'task',entityType:'core_action'};
  for(let d=0;d<=7;d++){
    await mod.routeOps(db,[rule],{...event,id:'ev'+d},[rule],at(1440*d));
    if(d===6)await assert.rejects(act('cutover',1,7),/seven complete/);
  }
  const inv=await mod.readPlatform(env,root,{kind:'inventory'},req);
  assert.equal(inv.rows[0].route.observations,8);
  await act('cutover',1,8);
  await assert.rejects(act('editRoute',2,8,{actions:[{kind:'notify',params:{employeeIds:['missing']}}]}),/active employees/);
  await act('editRoute',2,8,{actions:[{kind:'notify',params:{employeeIds:['manager'],title:'New {{entityId}}'}}]});
  await act('publishRoute',3,8);
  const e={...event,id:'later'};
  const chosen=await mod.routeOps(db,[rule],e,[rule]);
  for(let i=0;i<2;i++) await mod.applyRuleActions(env,e,chosen);
  assert.deepEqual(sql.prepare('SELECT title FROM core_notification').all().map(r=>r.title),['New task']);
  assert.equal(sql.prepare('SELECT employeeId FROM core_notification').get().employeeId,'manager');
  const changed={...rule,version:2};
  assert.deepEqual(await mod.routeOps(db,[changed],e,[changed]),[changed]);
  await act('rollback',4,8);
  assert.deepEqual(await mod.routeOps(db,[rule],e,[rule]),[rule]);
});
test('overdue sweep passes hydrated D1 dates to the digest once per task per IST day',async()=>{
  const {sql,db}=setup();
  for(const [id,nextEscalationAt] of [['future','2999-01-01'],['past','2020-01-01'],['second','2020-01-02']]){
    insertRow(sql,'core_action',{id,title:'Review '+id,assigneeId:'employee',status:'OPEN',nextEscalationAt});
  }
  const sweep=()=>mod.sweepOverdue(mod.prisma,[],1,db);
  const result=await sweep();
  assert.equal(result.emitted,1,result.error);
  assert.equal((await sweep()).emitted,1,'advance beyond the previously notified page');
  assert.equal((await sweep()).emitted,0);
  assert.deepEqual(sql.prepare('SELECT body FROM core_notification ORDER BY rowid').all().map(r=>r.body),['Review past','Review second']);
});
test('built-in timers compare actual alerts, preserve recipients and deduplicate repeated submissions',async()=>{
  const {env,sql,db}=setup();
  const task={id:'t',assigneeId:'employee',title:'Review'};
  const rules=(await mod.readPlatform(env,root,{kind:'inventory'},req)).builtins;
  const [digest,inbound]=rules;
  const act=(r,action,revision,day=-1)=>mod.migrateRule(env,'root',{action,revision,id:r.id,version:r.version,actions:r.actions},at(day*1440));
  for(const r of rules) await act(r,'shadow',0);
  const alert=d=>mod.inboundAlert(db,at(1440*d),'warning',2,0,'2 messages approaching 15-min SLA deadline');
  for(let d=0;d<7;d++){
    assert.match(await alert(d),/^2 messages/);
    await mod.overdueDigest(db,task,`ev${d}`,at(1440*d));
  }
  for(const r of rules) await act(r,'cutover',1,7);
  digest.actions[0].params={title:'Late',body:'Due: {{title}}',employeeIds:['manager']};
  inbound.actions[0].params.body='Pending: {{count}}';
  for(const r of rules){await act(r,'editRoute',2,7);await act(r,'publishRoute',3,7);}
  assert.equal(await alert(7),'Pending: 2');
  assert.equal(await alert(7),'');
  for(let i=0;i<2;i++)await mod.overdueDigest(db,task,'ev7',at(1440*7));
  const rows=sql.prepare('SELECT * FROM core_notification ORDER BY rowid').all();
  assert.equal(rows.length,8);assert.equal(rows.at(-1).employeeId,'employee');
  assert.equal(rows.at(-1).body,'Due: Review');
});
test('workflow organization archives reversibly, tracks facets, diffs versions and lists dependencies',async()=>{
  const {env,sql}=setup();
  const base=ui.starters('')[0];
  const savedA=await mod.command(env,'root',{action:'save',graph:{...base,name:'Workflow A'}},at(0));
  await mod.command(env,'root',{action:'publish',...savedA},at(0));
  const wfB={...base,name:'Workflow B',nodes:[
    {...base.nodes[0],id:'start'},
    {id:'call',kind:'run_workflow',x:200,y:0,workflowId:savedA.id,revision:1,inputs:[]},
    {id:'ok',kind:'stop',x:400,y:-80},{id:'fail',kind:'stop',x:400,y:80},
  ],edges:[{from:'start',to:'call',port:'next'},{from:'call',to:'ok',port:'next'},{from:'call',to:'fail',port:'error'}]};
  const savedB=await mod.command(env,'root',{action:'save',graph:wfB},at(0));

  const bulk=await mod.operate(env,root,{action:'bulk',op:'move',ids:[savedA.id,savedB.id],folder:'Sales'});
  assert.equal(bulk.updated,2);
  await mod.operate(env,root,{action:'bulk',op:'addLabels',ids:[savedA.id,savedB.id],labels:['outreach','team']});
  const facets=await mod.readPlatform(env,root,{kind:'folders'},req);
  assert.equal(facets.folders.find(f=>f.name==='Sales').count,2);
  assert.equal(facets.labels.find(l=>l.name==='outreach').count,2);
  await assert.rejects(mod.operate(env,user('sales'),{action:'bulk',op:'move',ids:[savedA.id],folder:'Nope'}),/access/i);

  const deps=await mod.readPlatform(env,root,{kind:'dependencies',id:savedA.id},req);
  assert.equal(deps.parents.length,1);assert.equal(deps.parents[0].id,savedB.id);
  assert.equal(deps.children.length,0);

  const archived=await mod.operate(env,root,{action:'archive',id:savedA.id});
  assert.equal(archived.archived,true);
  const active=await mod.readPlatform(env,root,{kind:'flows'},req);
  assert.equal(active.rows.some(r=>r.id===savedA.id),false);
  const hidden=await mod.readPlatform(env,root,{kind:'flows',archived:'1'},req);
  assert.equal(hidden.rows.find(r=>r.id===savedA.id).archived,true);
  const row=sql.prepare('SELECT enabled,revision FROM hlp_workflow WHERE id=?').get(savedA.id);
  assert.equal(row.enabled,0);
  await assert.rejects(mod.operate(env,root,{action:'resume',id:savedA.id,revision:row.revision}),/Restore this archived/);
  await mod.operate(env,root,{action:'restore',id:savedA.id});
  assert.equal(sql.prepare('SELECT enabled FROM hlp_workflow WHERE id=?').get(savedA.id).enabled,0);
  await mod.operate(env,root,{action:'resume',id:savedA.id,revision:row.revision});
  assert.equal(sql.prepare('SELECT enabled FROM hlp_workflow WHERE id=?').get(savedA.id).enabled,1);

  const edited={...base,name:'Workflow A renamed',nodes:[...base.nodes,{id:'note',kind:'note',x:500,y:120,body:'Release note'}]};
  const latest=sql.prepare('SELECT revision FROM hlp_workflow WHERE id=?').get(savedA.id);
  const saved2=await mod.command(env,'root',{action:'save',id:savedA.id,revision:latest.revision,graph:edited},at(0));
  assert.ok(saved2.revision>=2);
  const diff=await mod.readPlatform(env,root,{kind:'diff',id:savedA.id},req);
  assert.equal(diff.summary.renamed,true);
  assert.equal(diff.nodes.added.some(n=>n.id==='note'),true);
  assert.equal(diff.name.to,'Workflow A renamed');
  // Unrelated workflow callers and this workflow's child references stay separate.
  assert.equal((await mod.readPlatform(env,root,{kind:'dependencies',id:savedA.id},req)).parents.length,1);
});
test('SLA reopening restarts a fresh clock only after the task returns to an open state',async()=>{
  const {env,sql}=setup(),g=ui.starters('').at(-1);
  Object.assign(g.nodes[0],{mode:'manual',once:false});
  Object.assign(g.nodes[1],{employee:'manager',minutes:60,reopen:true});
  const saved=await publish(env,g);
  insertRow(sql,'core_action',{id:'reopen-me',category:'follow',title:'Reopened call',assigneeId:'employee',
    dueAt:at(90).toISOString(),createdAt:at(0).toISOString(),status:'OPEN'});
  await mod.command(env,'root',{...saved,action:'manual',ref:'reopen-me'},at(0));
  const tick=m=>mod.processWorkflows(env,at(m));
  await tick(0);
  const run=()=>sql.prepare('SELECT * FROM hlp_workflow_run').get();
  assert.equal(run().due,at(30).toISOString());
  sql.exec("UPDATE core_action SET status='DONE' WHERE id='reopen-me'");
  await tick(30);
  assert.equal(run().state,'waiting');assert.equal(run().due,'9999-12-31T00:00:00.000Z');
  await tick(40);await tick(45);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM core_notification').get().n,0);
  sql.exec("UPDATE core_action SET status='OPEN' WHERE id='reopen-me'");
  await tick(46);
  // Clock restarts at reopen: reminder is 30 minutes later, not the old deadline.
  assert.equal(run().due,at(76).toISOString());
  await tick(75);assert.equal(sql.prepare('SELECT COUNT(*) n FROM core_notification').get().n,0);
  await tick(76);
  assert.deepEqual(sql.prepare('SELECT title,employeeId FROM core_notification').all().map(r=>[r.title,r.employeeId]),[['SLA reminder','employee']]);
});
test('SLA analytics report compliance, acknowledgement misses and escalations from persisted runs',async()=>{
  const {env,sql}=setup();
  const now=Date.now(),iso=ms=>new Date(ms).toISOString();
  insertRow(sql,'hlp_workflow',{id:'w1',name:'SLA flow',draft:'{}',revision:1,live:1,enabled:1,cursor:0,slot:'',updatedAt:iso(now),error:''});
  const g={name:'SLA flow',account:'',nodes:[{id:'t',kind:'trigger',x:0,y:0,source:'work',mode:'manual'},{id:'e',kind:'stop',x:100,y:0}],edges:[{from:'t',to:'e',port:'next'}]};
  insertRow(sql,'hlp_workflow_version',{workflow:'w1',revision:1,publishedAt:iso(now),graph:JSON.stringify(g)});
  insertRow(sql,'core_action',{id:'a1',category:'follow',title:'Met task',status:'DONE',assigneeId:'employee',completedAt:iso(now+1800000)});
  insertRow(sql,'core_action',{id:'a2',category:'follow',title:'Late task',status:'OPEN',assigneeId:'employee'});
  insertRow(sql,'core_action_event',{id:'ev1',actionId:'a1',eventType:'acknowledged',createdAt:iso(now+600000)});
  insertRow(sql,'hlp_workflow_run',{id:'r1',workflow:'w1',revision:1,ref:'a1',occurrence:'o1',node:'t',state:'complete',
    due:iso(now),stamp:iso(now),started:iso(now),trace:'[]',reason:'',
    vars:JSON.stringify({__policy:{due:iso(now+3600000),ackDue:iso(now+1200000),alerts:[],status:'active',done:[]}})});
  insertRow(sql,'hlp_workflow_run',{id:'r2',workflow:'w1',revision:1,ref:'a2',occurrence:'o2',node:'t',state:'waiting',
    due:iso(now),stamp:iso(now),started:iso(now),trace:'[]',reason:'',
    vars:JSON.stringify({__policy:{due:iso(now-60000),ackDue:iso(now-30000),alerts:[],status:'active',done:[]}})});
  insertRow(sql,'hlp_workflow_intervention',{id:'i1',runId:'r2',taskId:'a2',workflow:'w1',revision:1,clock:'completion',
    originalOwner:'employee',assignee:'manager',stage:1,due:iso(now),opened:iso(now),updated:iso(now)});
  const analytics=await mod.readPlatform(env,root,{kind:'analytics',days:365},req);
  const w=analytics.workflows.find(x=>x.id==='w1');
  assert.deepEqual({tracked:w.sla.tracked,open:w.sla.open,met:w.sla.met,breached:w.sla.breached,
    ackMet:w.sla.ackMet,missedAck:w.sla.missedAck,escalations:w.sla.escalations,resolved:w.sla.resolved},
    {tracked:2,open:1,met:1,breached:1,ackMet:1,missedAck:1,escalations:1,resolved:0});
});
test('Ops rules convert into editable visual workflows without creating a second delivery path',async()=>{
  const {env,sql,db}=setup();
  insertRow(sql,'hlp_event_rule',{id:'rule',version:1,eventType:'quote.sent',name:'Quote sent alert',priority:10,enabled:1,
    conditionJson:JSON.stringify({all:[{path:'changes.status',op:'eq',value:'sent'},{path:'payload.total',op:'gte',value:'100000'}]})});
  insertRow(sql,'hlp_event_rule_action',{id:'a1',ruleId:'rule',kind:'notify',ord:0,
    paramsJson:JSON.stringify({employeeIds:['employee'],title:'Quote sent: {{number}}',body:'Follow up {{client}}'})});
  insertRow(sql,'hlp_event_rule_action',{id:'a2',ruleId:'rule',kind:'task',ord:1,
    paramsJson:JSON.stringify({assigneeId:'employee',title:'Call {{client}} about {{number}}',category:'ops:quote.sent',dueInHours:24,priority:'high'})});
  const converted=await mod.operate(env,root,{action:'convert',id:'rule',version:1});
  assert.equal(converted.created,true);
  const detail=await mod.readPlatform(env,root,{kind:'detail',id:converted.id},req);
  const graph=detail.graph;
  const trigger=graph.nodes.find(n=>n.kind==='trigger');
  assert.equal(trigger.source,'quotation');assert.equal(trigger.mode,'business');assert.equal(trigger.eventType,'quote.sent');
  const condition=graph.nodes.find(n=>n.kind==='condition');
  assert.equal(condition.join,'all');
  assert.deepEqual(condition.rules.map(r=>[r.field,r.op,r.value]),[['status','equals','sent'],['total','>=','100000']]);
  const notify=graph.nodes.find(n=>n.kind==='notify');
  assert.equal(notify.employee,'employee');assert.equal(notify.title,'Quote sent: {{number}}');assert.equal(notify.body,'Follow up {{client}}');
  const task=graph.nodes.find(n=>n.kind==='task');
  assert.equal(task.employee,'employee');assert.equal(task.category,'ops:quote.sent');assert.equal(task.priority,'HIGH');assert.equal(task.hours,24);
  assert.ok(graph.nodes.some(n=>n.kind==='note'&&n.body.includes('Quote sent alert')));
  assert.ok(graph.edges.some(e=>e.from==='when'&&e.port==='yes'&&e.to===notify.id));
  assert.ok(graph.edges.some(e=>e.from==='when'&&e.port==='no'&&e.to==='no'));
  const route=sql.prepare('SELECT * FROM hlp_workflow_ops WHERE ruleId=?').get('rule');
  assert.equal(route.workflowId,converted.id);assert.equal(route.mode,'legacy');
  const again=await mod.operate(env,root,{action:'convert',id:'rule',version:1});
  assert.equal(again.created,false);assert.equal(again.id,converted.id);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM hlp_workflow').get().n,1);
  await assert.rejects(mod.operate(env,root,{action:'publish',id:converted.id,revision:converted.revision}),/Ops-managed/);
  const yes=await mod.operate(env,root,{action:'test',graph,sample:{quotation:{number:'QT-1',client:'Aster',status:'sent',total:150000}}});
  assert.ok(yes.trace.some(t=>t.id==='when'&&t.port==='yes'));
  assert.ok(yes.trace.some(t=>t.id===task.id&&/Aster about QT-1/.test(t.result)));
  const no=await mod.operate(env,root,{action:'test',graph,sample:{quotation:{number:'QT-2',client:'Aster',status:'draft',total:150000}}});
  assert.ok(no.trace.some(t=>t.id==='when'&&t.port==='no'));
  assert.ok(!no.trace.some(t=>t.id===notify.id));
  insertRow(sql,'hlp_event_rule',{id:'bad',version:1,eventType:'quote.sent',name:'Unsupported field',enabled:1,
    conditionJson:JSON.stringify({all:[{path:'changes.rateStatus',op:'eq',value:'x'}]})});
  await assert.rejects(mod.operate(env,root,{action:'convert',id:'bad',version:1}),/not a field/);
  insertRow(sql,'hlp_event_rule',{id:'dynamic',version:1,eventType:'task.overdue',name:'Owner reminder',enabled:1,conditionJson:'{}'});
  insertRow(sql,'hlp_event_rule_action',{id:'a3',ruleId:'dynamic',kind:'notify',ord:0,
    paramsJson:JSON.stringify({employeeIds:['{{assigneeId}}'],title:'Due',body:'{{title}}'})});
  const dynamicConverted=await mod.operate(env,root,{action:'convert',id:'dynamic',version:1});
  const dynamicGraph=(await mod.readPlatform(env,root,{kind:'detail',id:dynamicConverted.id},req)).graph;
  const dynamic=dynamicGraph.nodes.find(n=>n.kind==='notify');
  assert.equal(dynamic.recipient,'field');assert.equal(dynamic.employeePath,'assigneeId');
});
