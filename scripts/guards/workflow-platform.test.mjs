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
  for(const file of ['0305_apflow_workflows','0306_workflow_advanced','0308_workflow_platform'])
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
