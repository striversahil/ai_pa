// Converted Ops rules: only a published visual version may decide what is sent,
// it must follow the same paths as the workflow engine, and the seven-day
// comparison judges what each person receives rather than how it is grouped.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,FRONTEND_SRC,bundleWorkerToFile,bundleToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const mod=await import(await bundleWorkerToFile([
  ['operate,readPlatform','modules/workflows/platform.ts'],['routeOps,migrateRule','modules/workflows/ops.ts'],
  ['getRuleForEdit','modules/ops/api.ts'],['initD1','shared/prisma-d1.ts'],['applyRuleActions','modules/ops/outcomes.ts'],
  ['slaTemplates','modules/workflows/templates.ts'],['preparePublication','modules/workflows/actions.ts'],
]));
const ui=await import(bundleToFile(join(FRONTEND_SRC,'integrations/workflows.ts'),{alias:{'@':FRONTEND_SRC}}));
const root={user:{id:'root'},roles:[],isRoot:true},req={page:1,limit:50,offset:0,q:''};
const day=d=>new Date(Date.parse('2027-01-04T05:00:00Z')+86400000*d);
const event={eventType:'quote.sent',entityId:'q1',entityType:'core_quote',changes:{},payload:{}};

async function converted(actions,condition={}) {
  const {sql,db}=sqliteD1(['core_log','core_quote','core_action','core_customer','core_notification','core_domain_event',
    'HumanResourcesMember','HumanResourcesSalaryTemplate','HumanResourcesShift','auth_user','auth_role','auth_user_role',
    'hlp_event_rule','hlp_event_rule_action','hlp_task_metadata']);
  for(const file of ['0305_apflow_workflows','0306_workflow_advanced','0308_workflow_platform','0309_workflow_operations','0310_workflow_enterprise'])
    sql.exec(readFileSync(join(BACKEND_DIR,'migrations',file+'.sql'),'utf8'));
  const batch=db.batch;
  db.batch=items=>items.every(s=>s.q.startsWith('SELECT'))?Promise.all(items.map(s=>s.all())):batch(items);
  const env={DB:db};mod.initD1(env);
  for(const id of ['manager','employee']) insertRow(sql,'HumanResourcesMember',{id,name:id,active:1,deleted:0});
  insertRow(sql,'hlp_event_rule',{id:'rule',version:1,eventType:'quote.sent',name:'Alert',conditionJson:JSON.stringify(condition),enabled:1});
  actions.forEach((a,ord)=>insertRow(sql,'hlp_event_rule_action',{id:'a'+ord,ruleId:'rule',kind:a.kind,ord,paramsJson:JSON.stringify(a.params||{})}));
  const {id}=await mod.operate(env,root,{action:'convert',id:'rule',version:1});
  const rule=await mod.getRuleForEdit(db,'rule');
  const route=()=>sql.prepare("SELECT * FROM hlp_workflow_ops WHERE ruleId='rule'").get();
  return {sql,db,env,id,rule,route,
    act:(action,d=0,extra={})=>mod.migrateRule(env,'root',{id:'rule',version:1,action,revision:route().revision,...extra},day(d)),
    send:async(key,d=0,over={},matched=[rule])=>mod.routeOps(db,[rule],{...event,...over,id:key},matched,day(d)),
    compared:()=>sql.prepare('SELECT COUNT(*) n,SUM(same) same FROM hlp_workflow_compare').get(),
    edit:async fn=>{
      const d=await mod.readPlatform(env,root,{kind:'detail',id},req);
      fn(d.graph);await mod.operate(env,root,{action:'save',id,revision:d.revision,graph:d.graph});
    }};
}
const notify=(...employeeIds)=>({kind:'notify',params:{employeeIds,title:'Original',body:'Text'}});
const insertBefore=(g,node,ports={})=>{
  const target=g.nodes.find(n=>n.kind==='notify'),edge=g.edges.find(e=>e.to===target.id);
  g.nodes.push({x:0,y:0,...node});edge.to=node.id;
  for(const [port,to] of Object.entries({next:target.id,...ports})) if(to) g.edges.push({from:node.id,port,to});
  return target;
};

test('saving a draft never changes a live rule; publishing does',async()=>{
  const t=await converted([notify('employee')]);
  await t.act('shadow');
  for(let d=0;d<=7;d++) await t.send('e'+d,d);
  await t.act('cutover',8);
  const title=async key=>(await t.send(key,8))[0].actions[0].params.title;
  assert.equal(await title('x'),'Original');
  await t.edit(g=>{g.nodes.find(n=>n.kind==='notify').title='Draft only';});
  assert.equal(await title('y'),'Original');
  const before=(await mod.readPlatform(t.env,root,{kind:'inventory'},req)).rows[0].route;
  assert.equal(before.linked,true);assert.ok(before.workflowRevision>before.visualRevision);
  await t.act('publishRoute',8);
  assert.equal(await title('z'),'Draft only');
  const after=(await mod.readPlatform(t.env,root,{kind:'inventory'},req)).rows[0].route;
  assert.equal(after.workflowRevision,after.visualRevision);
  await assert.rejects(t.act('editRoute',8,{actions:t.rule.actions}),/visual workflow/);
});

test('a live rule published before pinning existed keeps its published plan until it is published again',async()=>{
  const t=await converted([notify('employee')]);
  await t.act('shadow');
  t.sql.exec("UPDATE hlp_workflow_ops SET mode='live',graph=json_remove(graph,'$.visual','$.visualRevision')");
  await t.edit(g=>{g.nodes.find(n=>n.kind==='notify').title='Draft only';});
  assert.equal((await t.send('x'))[0].actions[0].params.title,'Original');
});

test('publishing names the step an Ops rule cannot run',async()=>{
  const t=await converted([notify('employee')]);
  await t.act('shadow');
  await t.edit(g=>{insertBefore(g,{id:'w',kind:'wait',label:'Three day pause',amount:3,unit:'days'});});
  await assert.rejects(t.act('publishRoute'),/Three day pause/);
  await t.edit(g=>{g.nodes.find(n=>n.id==='w').disabled=true;});
  await t.act('publishRoute');
  await t.edit(g=>{Object.assign(g.nodes.find(n=>n.kind==='notify'),{label:'Ping boss',recipient:'manager'});});
  await assert.rejects(t.act('publishRoute'),/Ping boss/);
  await t.edit(g=>{Object.assign(g.nodes.find(n=>n.kind==='notify'),{recipient:'explicit',employee:'nobody'});});
  await assert.rejects(t.act('publishRoute'),/active employees/);
});

test('published rules follow disabled steps, no branches and every matching route like the engine',async()=>{
  const t=await converted([notify('employee')]);
  await t.act('shadow');
  t.sql.exec("UPDATE hlp_workflow_ops SET mode='live'");
  const titles=async(key,over)=>(await t.send(key,0,over))[0].actions.map(a=>a.params.title);
  await t.edit(g=>{
    const end=g.nodes.find(n=>n.kind==='stop').id;
    g.nodes.push({id:'other',kind:'notify',x:0,y:0,employee:'manager',title:'Not sent status',body:'x'});
    g.edges.push({from:'other',port:'next',to:end});
    const edge=g.edges.find(e=>e.to===g.nodes.find(n=>n.title==='Original').id);
    g.nodes.push({id:'if',kind:'condition',x:0,y:0,rules:[{field:'status',op:'equals',value:'sent'}]});
    g.edges.push({from:'if',port:'yes',to:edge.to},{from:'if',port:'no',to:'other'});edge.to='if';
  });
  await t.act('publishRoute');
  assert.deepEqual(await titles('a',{changes:{status:'sent'}}),['Original']);
  assert.deepEqual(await titles('b',{changes:{status:'draft'}}),['Not sent status']);
  await t.edit(g=>{g.nodes.find(n=>n.id==='other').disabled=true;});
  await t.act('publishRoute');
  assert.deepEqual(await titles('c',{changes:{status:'draft'}}),[]);
  await t.edit(g=>{
    const original=g.nodes.find(n=>n.title==='Original').id,end=g.nodes.find(n=>n.kind==='stop').id;
    Object.assign(g.nodes.find(n=>n.id==='other'),{disabled:false});
    g.nodes=g.nodes.filter(n=>n.id!=='if');
    g.edges=g.edges.filter(e=>e.from!=='if');
    g.edges.find(e=>e.to==='if').to='r';
    g.nodes.push({id:'r',kind:'router',x:0,y:0,rules:[{field:'status',op:'present'},{field:'total',op:'>',value:'10'}]});
    g.edges.push({from:'r',port:'first',to:original},{from:'r',port:'second',to:'other'},{from:'r',port:'fallback',to:end},{from:'r',port:'done',to:end});
  });
  await t.act('publishRoute');
  assert.deepEqual(await titles('d',{changes:{status:'sent',total:50}}),['Original','Not sent status']);
  assert.deepEqual(await titles('e',{changes:{status:'sent',total:5}}),['Original']);
});

test('two-person rules, inherited text and tasks can pass the comparison; real differences still fail',async()=>{
  const task={kind:'task',params:{assigneeId:'employee',dueInHours:4,priority:'HIGH'}};
  const t=await converted([notify('employee','manager'),{kind:'notify',params:{employeeIds:['manager']}},task]);
  await t.act('shadow');
  await t.send('same');
  assert.deepEqual({...t.compared()},{n:1,same:1});
  await t.edit(g=>{g.nodes.find(n=>n.kind==='notify').employee='manager';});
  await t.act('publishRoute');
  await t.send('different');
  assert.deepEqual({...t.compared()},{n:2,same:1});
});

test('a visual workflow that fails to evaluate is recorded as a difference',async()=>{
  const t=await converted([notify('employee')]);
  await t.act('shadow');
  await t.edit(g=>{g.nodes.find(n=>n.kind==='notify').body='{{missingField}}';});
  await t.act('publishRoute');
  await t.send('broken');
  assert.deepEqual({...t.compared()},{n:1,same:0});
});

test('starters whose record names nobody ask for a person or role before use',async()=>{
  const asks=['Procurement sourcing','Customer response','Dispatch commitment','Overdue payment follow-up'];
  const {env}=await converted([notify('employee')]);
  for(const list of [mod.slaTemplates(),ui.templateLibrary('')]) {
    assert.deepEqual(list.filter(t=>t.ask).map(t=>t.name),asks);
    for(const t of list.filter(t=>t.ask)) {
      await assert.rejects(mod.preparePublication(env.DB,t.graph),/active employee/);
      const person=ui.withRecipient(t.graph,{recipient:'explicit',employee:'employee'});
      await mod.preparePublication(env.DB,person);
      const role=ui.withRecipient(t.graph,{recipient:'role',role:'sales'});
      await mod.preparePublication(env.DB,role);
      assert.equal(t.graph.nodes.find(n=>n.kind==='notify').employee||'','','the starter itself is not modified');
    }
  }
});
