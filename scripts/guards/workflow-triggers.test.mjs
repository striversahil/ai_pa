// Manual starts with or without a CRM record, and the staging sandbox where real
// runs record every outside effect instead of performing it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,bundleWorkerToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const mod=await import(await bundleWorkerToFile([
  ['operate,readPlatform','modules/workflows/platform.ts'],['processWorkflows,advance','modules/workflows/runner.ts'],
  ['validate,simulate','modules/workflows/engine.ts'],['startInput','modules/workflows/inputs.ts'],['initD1','shared/prisma-d1.ts'],
]));
const root={user:{id:'root'},roles:[],isRoot:true};
function setup(staging=false){
  const {sql,db}=sqliteD1(['core_log','core_quote','core_action','core_action_event','core_customer','core_notification',
    'core_domain_event','HumanResourcesMember','HumanResourcesSalaryTemplate','HumanResourcesShift','auth_user','auth_role',
    'hlp_event_rule','hlp_event_rule_action','hlp_ingested_data','auth_user_role','hlp_task_metadata','hlp_log_coverage','hlp_resolution_queue',
    'hlp_integration_instance','hlp_apflow_consent']);
  for(const file of ['0305_apflow_workflows','0306_workflow_advanced','0308_workflow_platform','0309_workflow_operations','0310_workflow_enterprise'])
    sql.exec(readFileSync(join(BACKEND_DIR,'migrations',file+'.sql'),'utf8'));
  const batch=db.batch;
  db.batch=items=>items.every(s=>/^\s*SELECT/i.test(s.q))?Promise.all(items.map(s=>s.all())):batch(items);
  const calls=[];
  const env={DB:db,AP_FLOW:{fetch:async req=>{calls.push(req.url);throw new Error('no outside calls');}},...(staging?{STAGING_PROXY_SECRET:'x'}:{})};
  mod.initD1(env);
  insertRow(sql,'HumanResourcesMember',{id:'p1',name:'Person',active:1,deleted:0});
  insertRow(sql,'core_quote',{id:'q1',quoteNo:'Q-1',customerId:'',status:'sent',total:150000,clientName:'Acme',contactEmail:'a@example.com',contactPhone:'9876543210',createdAt:'2027-01-04T05:00:00.000Z'});
  return {sql,env,calls};
}
const line=(trigger,steps,extra={})=>{
  const nodes=[{id:'start',kind:'trigger',x:0,y:0,cap:2,...trigger},...steps.map((s,i)=>({x:(i+1)*200,y:0,...s})),{id:'end',kind:'stop',x:900,y:0}];
  return {name:'Flow',account:'',nodes,edges:nodes.slice(1).map((n,i)=>({from:nodes[i].id,port:'next',to:n.id})),...extra};
};
const free={source:'input',mode:'manual',accepts:[
  {name:'client',label:'Client',type:'text',required:true,example:'Example Ltd'},{name:'qty',label:'Quantity',type:'number',example:'5'}]};
const notify={id:'tell',kind:'notify',employee:'p1',title:'Hi',body:'{{input.client}} wants {{input.qty}}'};
async function live(env,graph){
  const saved=await mod.operate(env,root,{action:'save',graph});
  await mod.operate(env,root,{action:'publish',...saved});
  return saved;
}
const run=(sql,id)=>sql.prepare('SELECT * FROM hlp_workflow_run WHERE id=?').get(id);
const trace=row=>JSON.parse(row.trace);

test('a manual workflow runs at once without a CRM record, using what was typed in',async()=>{
  const {sql,env}=setup(true);
  const saved=await live(env,line(free,[notify]));
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,input:{client:'Acme',qty:'12'}});
  const row=run(sql,runId);
  assert.equal(row.state,'complete',row.reason);
  assert.match(row.ref,/^input:/);
  assert.match(trace(row).find(s=>s.id==='tell').result,/Acme wants 12/);
});
test('start values are checked before anything runs',async()=>{
  const {sql,env}=setup(true);
  const saved=await live(env,line(free,[notify]));
  const start=input=>mod.operate(env,root,{action:'manual',...saved,input});
  await assert.rejects(start({qty:'1'}),/Client/);
  await assert.rejects(start({client:'A',qty:'many'}),/Quantity/);
  await assert.rejects(start({client:'A',other:'x'}),/other/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM hlp_workflow_run').get().n,0);
  const t={accepts:[{name:'on',type:'date'},{name:'ok',type:'boolean'}]};
  assert.deepEqual(mod.startInput(t,{on:'2027-02-28',ok:true}),{'input.on':'2027-02-28','input.ok':true});
  assert.throws(()=>mod.startInput(t,{on:'2027-02-30'}),/date/);
});
test('a record-free workflow refuses steps that need a record or an undeclared field',()=>{
  assert.throws(()=>mod.validate(line(free,[{...notify,body:'{{input.nope}}'}])),/nope/);
  assert.throws(()=>mod.validate(line({...free,mode:'created'},[notify])),/manual/i);
  assert.throws(()=>mod.validate(line({...free,accepts:[{name:'a b',type:'text'}]},[notify])),/field/i);
  assert.throws(()=>mod.validate(line({...free,accepts:[{name:'a',type:'text'},{name:'a',type:'text'}]},[notify])),/field/i);
  mod.validate(line(free,[notify]));
});
test('a manual workflow on a CRM record still starts by record and can also ask for values',async()=>{
  const {sql,env}=setup(true);
  const saved=await live(env,line({source:'quotation',mode:'manual',accepts:[{name:'why',type:'text'}]},[{...notify,body:'{{number}} because {{input.why}}'}]));
  await assert.rejects(mod.operate(env,root,{action:'manual',...saved}),/record/);
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,ref:'q1',input:{why:'urgent'}});
  assert.match(trace(run(sql,runId)).find(s=>s.id==='tell').result,/Q-1 because urgent/);
});
test('a test run uses the example values and never leaks them into a real run',()=>{
  const {trace}=mod.simulate(line(free,[notify]),{});
  assert.match(trace.find(s=>s.id==='tell').result,/Example Ltd wants 5/);
  assert.match(mod.simulate(line(free,[notify]),{input:{client:'Typed'}}).trace.find(s=>s.id==='tell').result,/Typed wants 5/);
  assert.deepEqual(mod.startInput(free,{client:'A'}),{'input.client':'A'});
});
test('the staging sandbox records messages, tasks, waits and CRM changes without doing them',async()=>{
  const {sql,env,calls}=setup(true);
  const before=JSON.stringify(sql.prepare('SELECT * FROM core_quote').all());
  const saved=await live(env,line({source:'quotation',mode:'manual'},[
    {id:'wait',kind:'wait',amount:3,unit:'days'},
    {id:'mail',kind:'email',subject:'Quote {{number}}',body:'Hello {{client}}'},
    {id:'wa',kind:'whatsapp',purpose:'quotation',body:'Hi {{client}}'},
    {id:'todo',kind:'task',employee:'p1',body:'Call {{client}}',hours:4},
    {...notify,body:'Done'},
  ]));
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,ref:'q1'});
  const row=run(sql,runId),steps=trace(row);
  assert.equal(row.state,'complete',row.reason);
  assert.deepEqual(steps.map(s=>s.id),['start','wait','mail','wa','todo','tell','end']);
  for(const id of ['wait','mail','wa','todo','tell']) assert.match(steps.find(s=>s.id===id).result,/^Sandbox · /);
  assert.match(steps.find(s=>s.id==='mail').result,/a@example\.com.*Hello Acme/);
  for(const table of ['core_action','core_notification','hlp_workflow_action']) assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0,table);
  assert.equal(JSON.stringify(sql.prepare('SELECT * FROM core_quote').all()),before);
  assert.deepEqual(calls,[]);
  assert.equal(await mod.processWorkflows(env,new Date()),0);
});
test('a sandbox message with no address is held, as the real one would be',async()=>{
  const {sql,env}=setup(true);
  const saved=await live(env,line(free,[{id:'mail',kind:'email',subject:'S',body:'B',toField:'input.client'}]));
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,input:{client:'not an address'}});
  assert.equal(run(sql,runId).state,'held');
});
test('outside staging nothing is sandboxed: a notification is really delivered',async()=>{
  const {sql,env}=setup();
  const saved=await live(env,line(free,[notify]));
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,input:{client:'Acme',qty:2}});
  const row=run(sql,runId);
  assert.equal(row.state,'complete',row.reason);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM hlp_workflow_action').get().n,1);
  assert.doesNotMatch(row.trace,/Sandbox/);
});
test('a sub-workflow finishes inside the same sandbox start',async()=>{
  const {sql,env}=setup(true);
  const child=await live(env,line(free,[{id:'out',kind:'set_output',outputs:[{name:'text',value:'got {{input.client}}'}]}]));
  const parent=line(free,[{id:'sub',kind:'run_workflow',workflowId:child.id,revision:child.revision,inputs:[{name:'client',value:'{{input.client}}'}]},{...notify,body:'{{output.text}}'}]);
  parent.edges.push({from:'sub',port:'error',to:'end'});
  const saved=await live(env,parent);
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,input:{client:'Acme'}});
  const row=run(sql,runId);
  assert.equal(row.state,'complete',row.reason);
  assert.match(trace(row).find(s=>s.id==='tell').result,/got Acme/);
});
test('the library names the AP Flow connections and the run list finds one run',async()=>{
  const {sql,env}=setup(true);
  insertRow(sql,'hlp_integration_instance',{id:'i',provider:'ap_flow',instanceKey:'main',enabled:1,configJson:'{}'});
  insertRow(sql,'hlp_integration_instance',{id:'o',provider:'ap_flow',instanceKey:'off',enabled:0,configJson:'{}'});
  assert.deepEqual((await mod.readPlatform(env,root,{kind:'library'},{page:1,limit:50,offset:0,q:''})).accounts,['main']);
  const saved=await live(env,line(free,[notify]));
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,input:{client:'Acme',qty:1}});
  await mod.operate(env,root,{action:'manual',...saved,input:{client:'Other',qty:1}});
  const page=await mod.readPlatform(env,root,{kind:'runs',run:runId},{page:1,limit:50,offset:0,q:''});
  assert.deepEqual(page.rows.map(r=>r.id),[runId]);
});
// An output with nothing after it ends the path, as in n8n.
const open=(trigger,nodes,edges)=>({name:'Open ends',account:'',nodes:[{id:'start',kind:'trigger',x:0,y:0,cap:2,...trigger},...nodes.map((n,i)=>({x:(i+1)*200,y:0,...n}))],
  edges:edges.map(([from,port,to])=>({from,port,to}))});
const end=async(graph,input={client:'Acme',qty:'12'})=>{
  const {sql,env}=setup(true),saved=await live(env,graph);
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,input});
  return {sql,env,row:run(sql,runId)};
};
test('a workflow may end after any step, without an End step',async()=>{
  assert.equal((await end(open(free,[],[]))).row.state,'complete');
  const {row}=await end(open(free,[notify],[['start','next','tell']]));
  assert.equal(row.state,'complete',row.reason);
  assert.deepEqual(trace(row).map(s=>s.id),['start','tell']);
  const g=open(free,[notify],[['start','next','tell']]);
  assert.deepEqual(mod.simulate(g,{}).trace.map(s=>s.id),['start','tell']);
  assert.equal(g.nodes.length,2,'the saved graph is not touched');
});
test('a loop and a router with open outputs still visit every item and route',async()=>{
  const each=open(free,[{id:'find',kind:'search',source:'quotation',limit:5},{id:'each',kind:'foreach',items:'records'},{...notify,body:'{{item.number}}'}],
    [['start','next','find'],['find','next','each'],['each','next','tell']]);
  const looped=await end(each);
  assert.equal(looped.row.state,'complete',looped.row.reason);assert.equal(trace(looped.row).filter(s=>s.id==='tell').length,1);
  const rule=(value)=>({field:'input.client',op:'equals',value});
  const split=open(free,[{id:'split',kind:'router',rules:[rule('Acme'),rule('Acme')]},notify],[['start','next','split'],['split','second','tell']]);
  const routed=await end(split);
  assert.equal(routed.row.state,'complete',routed.row.reason);assert.equal(trace(routed.row).filter(s=>s.id==='tell').length,1);
  assert.throws(()=>mod.validate(open(free,[{id:'each',kind:'foreach',items:'records'}],[['start','next','each']])),/inside/);
});
test('a wait at the end resumes and completes instead of starting again',async()=>{
  const {sql,env}=setup(); // live mode: the sandbox records waits without pausing
  const saved=await live(env,open(free,[{id:'pause',kind:'wait',amount:1,unit:'minutes'}],[['start','next','pause']]));
  const {runId}=await mod.operate(env,root,{action:'manual',...saved,input:{client:'Acme'}});
  const paused=run(sql,runId);
  assert.equal(paused.state,'waiting',paused.reason);assert.equal(paused.node,'path_end');
  const graph=sql.prepare('SELECT graph FROM hlp_workflow_version').get().graph;
  await mod.advance(env,{...paused,graph},new Date(Date.now()+120000));
  const last=run(sql,runId);
  assert.equal(last.state,'complete',last.reason);assert.deepEqual(trace(last).map(s=>s.id),['start','pause']);
});
test('an AI failure with no error path fails the test instead of passing quietly',()=>{
  const g=open(free,[{id:'ai1',kind:'ai',operation:'classify',prompt:'Sort',labels:'a,b'}],[['start','next','ai1']]);
  assert.throws(()=>mod.simulate(g,{ai:{ai1:{label:'zzz'}}}));
  const caught={...g,nodes:[...g.nodes,{id:'no',kind:'stop',x:9,y:9}],edges:[...g.edges,{from:'ai1',port:'error',to:'no'}]};
  assert.equal(mod.simulate(caught,{ai:{ai1:{label:'zzz'}}}).trace.at(-1).id,'no');
});
