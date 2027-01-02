// Schedules that run once per set time, CRM stage moves from one value to another,
// and the sandbox check that stands in for the minute cron on staging.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,bundleWorkerToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
import {schemaQuery,triggersFor} from '../../founder-os_backend/scripts/event-capture.mjs';
const mod=await import(await bundleWorkerToFile([
  ['operate,readPlatform','modules/workflows/platform.ts'],['processWorkflows','modules/workflows/runner.ts'],
  ['validate,simulate,nextSlot','modules/workflows/engine.ts'],['STAGE_FIELDS,sources','modules/workflows/registry.ts'],['initD1','shared/prisma-d1.ts'],
]));
const root={user:{id:'root'},roles:[],isRoot:true};
const tracked=['core_quote','core_action','core_customer','core_lead','Enquiry','CrmSalesOrder'];
function setup(staging=false){
  const {sql,db}=sqliteD1([...tracked,'core_log','core_action_event','core_notification',
    'core_domain_event','HumanResourcesMember','HumanResourcesSalaryTemplate','HumanResourcesShift','auth_user','auth_role',
    'hlp_event_rule','hlp_event_rule_action','hlp_ingested_data','auth_user_role','hlp_task_metadata','hlp_log_coverage','hlp_resolution_queue',
    'hlp_integration_instance','hlp_apflow_consent']);
  for(const file of ['0305_apflow_workflows','0306_workflow_advanced','0308_workflow_platform','0309_workflow_operations','0310_workflow_enterprise','0311_workflow_stage_moves'])
    sql.exec(readFileSync(join(BACKEND_DIR,'migrations',file+'.sql'),'utf8'));
  for(const t of sql.prepare(schemaQuery).all().filter(t=>tracked.includes(t.name)))
    for(const c of triggersFor(t)) sql.exec(`DROP TRIGGER IF EXISTS "${c.name}";`+c.sql);
  const batch=db.batch;
  db.batch=items=>items.every(s=>/^\s*SELECT/i.test(s.q))?Promise.all(items.map(s=>s.all())):batch(items);
  const env={DB:db,...(staging?{STAGING_PROXY_SECRET:'x'}:{})};
  mod.initD1(env);
  insertRow(sql,'HumanResourcesMember',{id:'p1',name:'Person',active:1,deleted:0});
  enquiry(sql,'e1');
  return {sql,env};
}
const at='2027-01-04T05:00:00.000Z';
const enquiry=(sql,id,extra={})=>insertRow(sql,'Enquiry',{id,enquiryNumber:'N-'+id,clientCompany:'Acme',status:'new',rateStatus:'pending',unqualifiedAt:'',createdAt:at,updatedAt:at,...extra});
const line=(trigger,steps=[notify('{{slot}}')])=>{
  const nodes=[{id:'start',kind:'trigger',x:0,y:0,cap:2,...trigger},...steps];
  return {name:'Flow',account:'',nodes,edges:nodes.slice(1).map((n,i)=>({from:nodes[i].id,port:'next',to:n.id}))};
};
const notify=body=>({id:'tell',kind:'notify',x:200,y:0,employee:'p1',title:'Hi',body});
const clock={source:'input',mode:'schedule',times:'10:00',days:'0123456'};
async function live(env,graph){
  const saved=await mod.operate(env,root,{action:'save',graph});
  await mod.operate(env,root,{action:'publish',...saved});
  return saved;
}
const runs=sql=>sql.prepare('SELECT * FROM hlp_workflow_run ORDER BY rowid').all();
const due=(sql,slot)=>sql.prepare('UPDATE hlp_workflow SET slot=?').run(slot);
const later=(iso,min)=>new Date(Date.parse(iso)+min*60000);
const slot='2030-01-07T04:30:00.000Z'; // Monday 10:00 IST

test('a schedule without a CRM record runs exactly once per set time',async()=>{
  const {sql,env}=setup();
  await live(env,line(clock));due(sql,slot);
  await mod.processWorkflows(env,later(slot,-1));
  assert.equal(runs(sql).length,0,'not before its time');
  await mod.processWorkflows(env,later(slot,1));
  await mod.processWorkflows(env,later(slot,2));
  assert.equal(runs(sql).length,1);
  const row=runs(sql)[0],steps=JSON.parse(row.trace);
  assert.match(row.ref,/^input:/);assert.equal(row.occurrence,slot);
  assert.match(steps[0].result,/schedule.*10:00/i);
  assert.equal(sql.prepare('SELECT slot FROM hlp_workflow').get().slot,'2030-01-08T04:30:00.000Z');
  await mod.processWorkflows(env,later('2030-01-08T04:30:00.000Z',0));
  assert.equal(runs(sql).length,2,'and again at the next time');
});
test('a repeated delivery of the same slot cannot start a second run, and missed times are not replayed',async()=>{
  const {sql,env}=setup();
  await live(env,line({...clock,once:true}));due(sql,slot);
  await mod.processWorkflows(env,later(slot,1));due(sql,slot);
  await mod.processWorkflows(env,later(slot,1));
  assert.equal(runs(sql).length,1);
  await mod.processWorkflows(env,later(slot,60*24*3+5)); // three days late
  assert.equal(runs(sql).length,2,'one catch-up run, not three; "once" is a per-record setting');
  assert.equal(sql.prepare('SELECT slot FROM hlp_workflow').get().slot,'2030-01-11T04:30:00.000Z');
});
test('times, intervals and month dates give the right next slot; old schedules are unchanged',()=>{
  const next=(t,after)=>mod.nextSlot(t,new Date(after));
  assert.equal(next({times:'16:00, 10:00',days:'1'},slot),'2030-01-07T10:30:00.000Z');
  assert.equal(next({times:'10:00',days:'1'},slot),'2030-01-14T04:30:00.000Z');
  const every={repeat:'interval',every:15,days:'12345'};
  assert.equal(next(every,slot),'2030-01-07T04:45:00.000Z');
  assert.equal(next({...every,every:60,opens:'09:30',closes:'18:00'},slot),'2030-01-07T05:00:00.000Z');
  assert.equal(next({...every,every:60,opens:'09:30',closes:'18:00'},'2030-01-07T12:30:00.000Z'),'2030-01-08T04:00:00.000Z');
  const month={repeat:'monthly',dates:'1,31',times:'10:00'};
  assert.equal(next(month,'2030-01-31T04:30:00.000Z'),'2030-02-01T04:30:00.000Z');
  assert.equal(next({...month,dates:'31'},'2030-01-31T04:30:00.000Z'),'2030-03-31T04:30:00.000Z');
});
test('schedule settings are checked before publishing',()=>{
  const bad=(t,re)=>assert.throws(()=>mod.validate(line({...clock,...t})),re);
  mod.validate(line(clock));mod.validate(line({...clock,repeat:'interval',every:30}));mod.validate(line({...clock,repeat:'monthly',dates:'1,15'}));
  bad({times:'25:00'},/HH:mm/);bad({days:''},/weekday/i);bad({repeat:'interval',every:7},/interval/i);
  bad({repeat:'interval',every:30,opens:'18:00',closes:'09:00'},/before/);bad({repeat:'monthly',dates:'0,40'},/1–31/);bad({repeat:'yearly'},/repeat/i);
  bad({accepts:[{name:'a',type:'text'}]},/ask for/);
});
test('a schedule cannot notify "the person who started it", as nobody did',async()=>{
  const {env}=setup(true);
  await assert.rejects(live(env,line(clock,[{...notify('x'),recipient:'actor'}])),/named person/);
});
test('a test run says it started on a schedule',()=>{
  assert.match(mod.simulate(line(clock),{now:slot}).trace[0].result,/schedule.*10:00/i);
});
test('a schedule for each matching record still runs once per record',async()=>{
  const {sql,env}=setup();
  enquiry(sql,'e2');enquiry(sql,'e3',{status:'closed'});
  await live(env,line({source:'enquiry',mode:'schedule',times:'10:00',days:'0123456',rules:[{field:'status',op:'equals',value:'new'}]}));due(sql,slot);
  await mod.processWorkflows(env,later(slot,1));
  assert.deepEqual(runs(sql).map(r=>r.ref),['e1','e2']);
  assert.match(JSON.parse(runs(sql)[0].trace)[0].result,/^enquiry schedule$/);
});

const moves={source:'enquiry',mode:'changed',field:'rateStatus',fromValue:'pending',toValue:'rates_received'};
const set=(sql,value,id='e1',field='rateStatus')=>sql.prepare(`UPDATE Enquiry SET ${field}=? WHERE id=?`).run(value,id);
test('a stage trigger starts only for the chosen from and to',async()=>{
  const {sql,env}=setup();
  enquiry(sql,'e2',{rateStatus:'sourcing'});
  await live(env,line(moves));
  set(sql,'rates_received','e2');set(sql,'new note','e1','status');
  await mod.processWorkflows(env,new Date());
  assert.equal(runs(sql).length,0,'another from, another field');
  set(sql,'Rates_Received');
  await mod.processWorkflows(env,new Date());await mod.processWorkflows(env,new Date());
  assert.deepEqual(runs(sql).map(r=>r.ref),['e1']);
});
test('a move is caught even when the record moved on again before the check',async()=>{
  const {sql,env}=setup();
  await live(env,line(moves));
  for(const v of ['rates_received','pending','rates_received','closed']) set(sql,v);
  await mod.processWorkflows(env,new Date());await mod.processWorkflows(env,new Date());
  assert.equal(runs(sql).length,2);assert.ok(runs(sql).every(r=>r.state==='complete'),runs(sql)[0].reason);
});
test('leaving from or to empty means any value; earlier moves never count',async()=>{
  const {sql,env}=setup();
  set(sql,'rates_received');
  await live(env,line({...moves,fromValue:''}));await live(env,line({...moves,toValue:' '}));
  await mod.processWorkflows(env,new Date());
  assert.equal(runs(sql).length,0);
  set(sql,'pending');set(sql,'quoted');
  await mod.processWorkflows(env,new Date());
  assert.equal(runs(sql).length,1,'only the second workflow: left pending');
});
test('every stage the picker offers is recorded, and only those',()=>{
  const {sql}=setup();
  for(const [source,fields] of Object.entries(mod.STAGE_FIELDS)) for(const field of fields) {
    const table=mod.sources[source],id='row-'+source;
    if(!sql.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(id)) insertRow(sql,table,{id,[field]:'a'});else sql.prepare(`UPDATE ${table} SET ${field}='a' WHERE id=?`).run(id);
    sql.exec('DELETE FROM hlp_workflow_stage_move');
    sql.prepare(`UPDATE ${table} SET ${field}='b' WHERE id=?`).run(id);sql.prepare(`UPDATE ${table} SET ${field}='b' WHERE id=?`).run(id);
    const {before,after,ref,...row}=sql.prepare('SELECT source,ref,field,"before","after" FROM hlp_workflow_stage_move').all().at(0)||{};
    assert.deepEqual([row.source,row.field,ref,before,after],[source,field,id,'a','b']);
    assert.equal(sql.prepare('SELECT COUNT(*) n FROM hlp_workflow_stage_move').get().n,1,'saving the same value is not a move');
  }
});
test('stage settings are checked before publishing',()=>{
  const bad=(t,re)=>assert.throws(()=>mod.validate(line({...moves,...t})),re);
  mod.validate(line(moves));
  bad({toValue:'Pending'},/different/);bad({field:'client'},/stage/);bad({includeCreated:true},/newly created/);
});
test('a change trigger without from and to works as before, new records included',async()=>{
  const {sql,env}=setup();
  await live(env,line({source:'enquiry',mode:'changed',field:'rateStatus',includeCreated:true}));
  set(sql,'sourcing');enquiry(sql,'e2');
  await mod.processWorkflows(env,new Date());
  assert.deepEqual(runs(sql).map(r=>r.ref).sort(),['e1','e2']);
});
test('on staging, Check now runs the real trigger and records instead of sending',async()=>{
  const {sql,env}=setup(true);
  const check=saved=>mod.operate(env,root,{action:'checkTrigger',...saved});
  const timed=await live(env,line(clock));
  const first=await check(timed);
  assert.equal(first.started,1);assert.equal(runs(sql)[0].state,'complete',runs(sql)[0].reason);assert.equal(first.runId,runs(sql)[0].id);
  assert.equal((await check(timed)).started,1,'each press counts as one set time');
  const staged=await live(env,line(moves)),made=await live(env,line({source:'enquiry',mode:'created'}));
  assert.equal((await check(staged)).started,0);
  set(sql,'rates_received');enquiry(sql,'e9');
  assert.equal((await check(staged)).started,1);assert.equal((await check(staged)).started,0);
  assert.equal((await check(made)).started,1);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM core_notification').get().n,0);
  assert.equal(await mod.processWorkflows(env,new Date()),0);
});
test('Check now is refused outside staging and for paused or manual workflows',async()=>{
  const real=setup(),saved=await live(real.env,line(clock));
  await assert.rejects(mod.operate(real.env,root,{action:'checkTrigger',...saved}),/sandbox/);
  const {env}=setup(true),paused=await live(env,line(clock)),manual=await live(env,line({source:'input',mode:'manual'}));
  await mod.operate(env,root,{action:'pause',id:paused.id});
  await assert.rejects(mod.operate(env,root,{action:'checkTrigger',...paused}),/live/);
  await assert.rejects(mod.operate(env,root,{action:'checkTrigger',...manual}),/live/);
});
test('the editor can list the stage values in use, for allowed fields only',async()=>{
  const {sql,env}=setup(true);
  enquiry(sql,'e2',{rateStatus:'sourcing'});
  const read=(source,field)=>mod.readPlatform(env,root,{kind:'stageValues',source,field},{page:1,limit:50,offset:0,q:''});
  assert.deepEqual(await read('enquiry','rateStatus'),['pending','sourcing']);
  await assert.rejects(read('enquiry','clientCompany'),/stage/);await assert.rejects(read('constructor','x'),/stage/);
  const lib=await mod.readPlatform(env,root,{kind:'library'},{page:1,limit:50,offset:0,q:''});
  assert.deepEqual(lib.stages,mod.STAGE_FIELDS);
});
