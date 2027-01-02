// Workflows started by another workflow: called with declared values, or through a named custom event.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,FRONTEND_SRC,bundleToFile,bundleWorkerToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const mod=await import(await bundleWorkerToFile([
  ['operate,readPlatform','modules/workflows/platform.ts'],['validate,simulate','modules/workflows/engine.ts'],
  ['receiveEvent','modules/workflows/custom-events.ts'],['CALLS_PER_MINUTE,EVENTS_HOOK,receiveCall','modules/workflows/hooks.ts'],
  ['registerWorkflowStartRoutes','worker/routes/workflow-starts.ts'],['initD1','shared/prisma-d1.ts'],
]));
const load=file=>import(bundleToFile(join(FRONTEND_SRC,'integrations',file),{alias:{'@':FRONTEND_SRC}}));
const fe=await load('workflow-triggers.ts'),starts=await load('workflow-starts.ts');
const root={user:{id:'root',name:'Owner'},roles:[],isRoot:true},staff={user:{id:'u1',name:'Asha'},roles:['sales'],isRoot:false};
const page={page:1,limit:50,offset:0,q:''};
function setup(staging=true){
  const {sql,db}=sqliteD1(['core_log','core_quote','core_action','core_action_event','core_customer','core_notification',
    'core_domain_event','HumanResourcesMember','HumanResourcesSalaryTemplate','HumanResourcesShift','auth_user','auth_role',
    'hlp_event_rule','hlp_event_rule_action','hlp_ingested_data','auth_user_role','hlp_task_metadata','hlp_log_coverage','hlp_resolution_queue',
    'hlp_integration_instance','hlp_apflow_consent']);
  for(const file of ['0305_apflow_workflows','0306_workflow_advanced','0308_workflow_platform','0309_workflow_operations','0310_workflow_enterprise','0312_workflow_webhooks'])
    sql.exec(readFileSync(join(BACKEND_DIR,'migrations',file+'.sql'),'utf8'));
  const batch=db.batch;
  db.batch=items=>items.every(s=>/^\s*SELECT/i.test(s.q))?Promise.all(items.map(s=>s.all())):batch(items);
  const env={DB:db,SHARED_SECRET:'test-only',...(staging?{STAGING_PROXY_SECRET:'x'}:{})};
  mod.initD1(env);
  insertRow(sql,'HumanResourcesMember',{id:'p1',name:'Person',active:1,deleted:0});
  insertRow(sql,'auth_user',{id:'root',email:'r@example.test',name:'Owner',isRoot:1,createdAt:'2027-01-01'});
  insertRow(sql,'auth_user',{id:'u1',email:'u@example.test',name:'Asha',isRoot:0,createdAt:'2027-01-01'});
  return {sql,env};
}
const flow=(name,trigger,...steps)=>{
  const nodes=[{id:'start',kind:'trigger',x:0,y:0,cap:2,source:'input',...trigger},...steps.map((s,i)=>({x:(i+1)*200,y:0,...s}))];
  return {name,account:'',nodes,edges:nodes.slice(1).map((n,i)=>({from:nodes[i].id,port:'next',to:n.id}))};
};
const tell=body=>({id:'tell',kind:'notify',employee:'p1',title:'Hi',body});
const manual={mode:'manual',accepts:[{name:'who',type:'text'}]};
const called={mode:'called',accepts:[{name:'client',label:'Client',type:'text',required:true,example:'Example Ltd'},{name:'qty',type:'number',example:'5'}]};
const custom={mode:'custom',eventName:'order.paid',accepts:[{name:'client',label:'Client',type:'text',required:true,example:'Example Ltd'}]};
const call=(child,inputs,extra={})=>({id:'sub',kind:'run_workflow',workflowId:child.id,revision:child.revision,inputs:Object.entries(inputs).map(([name,value])=>({name,value})),...extra});
const sendStep=(inputs={client:'{{input.who}}'},eventName='order.paid')=>({id:'send',kind:'send_event',eventName,inputs:Object.entries(inputs).map(([name,value])=>({name,value}))});
async function live(env,graph){
  const saved=await mod.operate(env,root,{action:'save',graph});
  await mod.operate(env,root,{action:'publish',...saved});
  return saved;
}
const start=(env,saved,who='Acme')=>mod.operate(env,root,{action:'manual',...saved,input:{who}});
const runs=(sql,id)=>sql.prepare('SELECT * FROM hlp_workflow_run WHERE workflow=? ORDER BY rowid').all(id);
const said=(row,id='tell')=>JSON.parse(row.trace).find(s=>s.id===id)?.result;
const status=code=>e=>e.status===code;

test('a called workflow gets checked, typed values and hands its results back',async()=>{
  const {sql,env}=setup();
  const child=await live(env,flow('Child',called,{id:'out',kind:'set_output',outputs:[{name:'text',value:'{{input.client}} x {{input.qty.add(1)}}'}]}));
  const parent=await live(env,flow('Parent',manual,call(child,{client:'{{input.who}}',qty:'12'}),tell('{{output.text}}')));
  await start(env,parent);
  assert.equal(runs(sql,parent.id)[0].state,'complete',runs(sql,parent.id)[0].reason);
  assert.match(said(runs(sql,parent.id)[0]),/Acme x 13/);
  assert.match(said(runs(sql,child.id)[0],'start'),/another workflow/i);
});
test('publishing the caller names a missing or unknown value',async()=>{
  const {env}=setup(),child=await live(env,flow('Child',called,tell('x')));
  await assert.rejects(live(env,flow('P',manual,call(child,{qty:'1'}))),/Child.*Client/);
  await assert.rejects(live(env,flow('P',manual,call(child,{client:' '}))),/Child.*Client/);
  await assert.rejects(live(env,flow('P',manual,call(child,{client:'A',other:'1'}))),/Child.*other/);
  await live(env,flow('P',manual,call(child,{client:'A'})));
});
test('a value of the wrong type takes the error path, or holds the caller',async()=>{
  const {sql,env}=setup(),child=await live(env,flow('Child',called,tell('x')));
  const bad=flow('P',manual,call(child,{client:'A',qty:'{{input.who}}'}));
  const held=await live(env,bad);await start(env,held,'many');
  assert.equal(runs(sql,held.id)[0].state,'held');assert.match(runs(sql,held.id)[0].reason,/number/);
  const caught=structuredClone(bad);caught.nodes.push({...tell('caught'),x:400,y:200});caught.edges.push({from:'sub',port:'error',to:'tell'});
  const ok=await live(env,caught);await start(env,ok,'many');
  assert.match(said(runs(sql,ok.id)[0]),/caught/);assert.equal(runs(sql,child.id).length,0);
});
test('a called workflow also works from a CRM record, and older children still take loose text',async()=>{
  const {sql,env}=setup();
  insertRow(sql,'core_quote',{id:'q1',quoteNo:'Q1',clientName:'Acme',status:'sent',total:5,createdAt:new Date().toISOString()});
  const child=await live(env,flow('Child',called,tell('{{input.client}}')));
  const old=await live(env,flow('Old',{mode:'manual',accepts:[]},{id:'out',kind:'set_output',outputs:[{name:'text',value:'loose'}]}));
  const parent=await live(env,flow('Parent',{source:'quotation',mode:'manual'},call(child,{client:'{{client}}'}),{...call(old,{anything:'1'}),id:'sub2'},tell('{{output.text}}')));
  await mod.operate(env,root,{action:'manual',...parent,ref:'q1'});
  assert.match(said(runs(sql,child.id)[0]),/Acme/);assert.match(said(runs(sql,parent.id)[0]),/loose/);
});
test('called and custom workflows are never started by Run, Check now or the minute check',async()=>{
  const {env}=setup();
  for(const t of [called,custom]) {
    const saved=await live(env,flow('F',t,tell('x')));
    await assert.rejects(mod.operate(env,root,{action:'manual',...saved}),/manual/);
    await assert.rejects(mod.operate(env,root,{action:'checkTrigger',...saved}),/by itself/);
  }
  const rows=(await mod.readPlatform(env,root,{kind:'flows'},page)).rows;
  assert.deepEqual(rows.map(r=>r.startsBy).sort(),['called','custom']);
});

test('an event step starts every live listener at once, each with the values it asks for',async()=>{
  const {sql,env}=setup();
  const a=await live(env,flow('A',custom,tell('A {{input.client}}')));
  const b=await live(env,flow('B',{...custom,accepts:[...custom.accepts,{name:'qty',type:'number'}]},tell('B {{input.qty}}')));
  const other=await live(env,flow('C',{...custom,eventName:'order.lost'},tell('C')));
  const paused=await live(env,flow('D',custom,tell('D')));await mod.operate(env,root,{action:'pause',id:paused.id});
  const sender=await live(env,flow('S',manual,sendStep({client:'{{input.who}}',qty:'3'}),tell('sent')));
  await start(env,sender);
  assert.match(said(runs(sql,a.id)[0]),/A Acme/);assert.match(said(runs(sql,b.id)[0]),/B 3/);
  assert.equal(runs(sql,a.id)[0].state,'complete');assert.match(said(runs(sql,a.id)[0],'start'),/order\.paid/);
  assert.equal(runs(sql,other.id).length+runs(sql,paused.id).length,0);
  const row=runs(sql,sender.id)[0];
  assert.equal(row.state,'complete',row.reason);assert.match(said(row,'send'),/started 2/);
});
test('a listener missing a required value is skipped and named; the sender carries on',async()=>{
  const {sql,env}=setup(),a=await live(env,flow('Needs client',custom,tell('x')));
  const sender=await live(env,flow('S',manual,sendStep({other:'1'}),tell('sent')));await start(env,sender);
  const row=runs(sql,sender.id)[0];
  assert.match(said(row,'send'),/Needs client.*Client/);assert.equal(row.state,'complete');assert.equal(runs(sql,a.id).length,0);
  const quiet=await live(env,flow('Q',manual,sendStep({},'nobody.listens')));await start(env,quiet);
  assert.match(said(runs(sql,quiet.id)[0],'send'),/no live workflow/i);
});
test('workflows that start each other through events stop instead of looping for ever',async()=>{
  const {sql,env}=setup();
  await assert.rejects(live(env,flow('Self',custom,sendStep({client:'x'}))),/starts it/);
  const any={mode:'custom',accepts:[]};
  const ping=await live(env,flow('Ping',{...any,eventName:'ping'},sendStep({},'pong')));
  const pong=await live(env,flow('Pong',{...any,eventName:'pong'},sendStep({},'ping')));
  const sender=await live(env,flow('S',manual,sendStep({},'ping')));await start(env,sender);
  const all=[...runs(sql,ping.id),...runs(sql,pong.id)];
  assert.ok(all.length>=3&&all.length<=6,String(all.length));
  assert.equal(all.filter(r=>r.state==='held'&&/loop/.test(r.reason)).length,1);
});
test('an event sent outside staging really delivers',async()=>{
  const {sql,env}=setup(false),a=await live(env,flow('A',custom,tell('A {{input.client}}')));
  await start(env,await live(env,flow('S',manual,sendStep())));
  assert.equal(runs(sql,a.id)[0].state,'complete');
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM hlp_workflow_action').get().n,1);
});

const eventToken=async env=>{const h=await mod.operate(env,root,{action:'hook',op:'create',id:mod.EVENTS_HOOK});return {...h,token:h.path.split('/').pop()};};
const post=(env,token,body,extra={})=>mod.receiveEvent(env,{token,raw:typeof body==='string'?body:JSON.stringify(body),type:'application/json',eventId:'',...extra},new Date());
test('another system can send the event to one secret address; repeats run once',async()=>{
  const {sql,env}=setup(),a=await live(env,flow('A',custom,tell('x'))),h=await eventToken(env);
  assert.match(h.path,/^\/api\/webhooks\/workflow-event\//);
  const body={event:'order.paid',id:'e1',data:{client:'Acme',extra:{a:1}}};
  assert.equal((await post(env,h.token,body)).runIds.length,1);
  assert.equal((await post(env,h.token,body)).runIds.length,0);
  assert.equal((await post(env,h.token,{...body,id:undefined})).runIds.length,1);
  assert.equal(runs(sql,a.id).length,2);
  const refused=await post(env,h.token,{event:'order.paid',data:{}});
  assert.equal(refused.runIds.length,0);assert.deepEqual(refused.problems,['Enter Client']);
  assert.ok(!JSON.stringify(refused).includes('"A"'),'workflow names stay private');
  await assert.rejects(post(env,'nope',body),status(404));await assert.rejects(post(env,h.token,{event:'Bad Name'}),/event/i);await assert.rejects(post(env,h.token,'{'),/JSON/);
});
test('the event address and workflow addresses do not open each other, and replacing it closes the old one',async()=>{
  const {env}=setup(),w=await live(env,flow('W',{mode:'webhook',accepts:[]},tell('x'))),h=await eventToken(env);
  const own=(await mod.readPlatform(env,root,{kind:'hook',id:w.id},page)).path.split('/').pop();
  await assert.rejects(post(env,own,{event:'order.paid'}),status(404));
  await assert.rejects(mod.receiveCall(env,{token:h.token,raw:'{}',type:'',signature:'',eventId:'',test:false},new Date()),status(404));
  await mod.operate(env,root,{action:'hook',op:'rotate',id:mod.EVENTS_HOOK});
  await assert.rejects(post(env,h.token,{event:'order.paid'}),status(404));
  await assert.rejects(mod.operate(env,staff,{action:'hook',op:'create',id:mod.EVENTS_HOOK}),status(403));
});
test('the event address is rate limited',async()=>{
  const {env}=setup(),{token}=await eventToken(env),now=new Date('2027-01-04T05:00:10Z');
  const one=()=>mod.receiveEvent(env,{token,raw:'{"event":"a.b"}',type:'',eventId:''},now);
  for(let i=0;i<mod.CALLS_PER_MINUTE;i++) await one();
  await assert.rejects(one(),status(429));
});
test('the owner can send a sample event by hand; nobody else can',async()=>{
  const {sql,env}=setup(),a=await live(env,flow('A',custom,tell('{{input.client}}')));
  const sent=await mod.operate(env,root,{action:'sendEvent',event:'order.paid',data:{client:'Sample Ltd'}});
  assert.equal(sent.started,1);assert.equal(runs(sql,a.id)[0].id,sent.runId);assert.match(said(runs(sql,a.id)[0]),/Sample Ltd/);
  await assert.rejects(mod.operate(env,root,{action:'sendEvent',event:'order.paid',data:{}}),/Client/);
  await assert.rejects(mod.operate(env,staff,{action:'sendEvent',event:'order.paid',data:{client:'x'}}),status(403));
});
test('only the owner account publishes a custom event workflow, and sharing cannot hand out the sending step',async()=>{
  const {sql,env}=setup(),saved=await mod.operate(env,root,{action:'save',graph:flow('A',custom,tell('x'))});
  sql.prepare("UPDATE hlp_workflow SET ownerId='u1'").run();
  await assert.rejects(mod.operate(env,staff,{action:'publish',...saved}),/owner account/);
  const s=await mod.operate(env,root,{action:'save',graph:flow('S',manual,sendStep())});
  sql.prepare("UPDATE hlp_workflow SET ownerId='u1' WHERE id=?").run(s.id);
  await assert.rejects(mod.operate(env,staff,{action:'publish',...s}),status(403));
});
test('settings are checked and tests use the examples without starting anything',()=>{
  const bad=(g,re)=>assert.throws(()=>mod.validate(g),re);
  bad(flow('A',{...custom,eventName:'Order Paid'},tell('x')),/event/i);bad(flow('A',{...custom,eventName:undefined},tell('x')),/event/i);
  bad(flow('A',manual,sendStep({},'')),/event/i);bad(flow('A',{source:'quotation',mode:'called'},tell('x')),/CRM record/);
  const text=(g,i=1)=>mod.simulate(g,{}).trace[i].result;
  assert.match(text(flow('A',called,tell('{{input.client}} {{input.qty.add(1)}}'))),/Example Ltd 6/);
  assert.match(text(flow('A',custom,tell('{{input.client}}'))),/Example Ltd/);
  assert.match(text(flow('A',manual,sendStep({client:'fixed'}))),/Would send.*order\.paid/);
});
test('the route answers plainly and carries the runs on afterwards',async()=>{
  const {sql,env}=setup(),a=await live(env,flow('A',custom,tell('x'))),{token}=await eventToken(env),routes={},later=[];
  mod.registerWorkflowStartRoutes({get(){},post:(p,h)=>{routes[p]=h;}});
  const send=async body=>{
    const raw=new Request('http://x/',{method:'POST',body,headers:{'content-type':'application/json'}});
    const res=await routes['/api/webhooks/workflow-event/:token']({env,req:{raw,url:raw.url,param:()=>token,header:k=>raw.headers.get(k)??undefined},set(){},get(){},json:(b,s=200)=>({b,s}),executionCtx:{waitUntil:p=>later.push(p)}});
    await Promise.all(later);return res;
  };
  assert.deepEqual(await send('{"event":"order.paid","data":{"client":"A"}}'),{b:{ok:true,started:1},s:202});
  assert.equal(runs(sql,a.id)[0].state,'complete');
  assert.deepEqual(await send('{"event":"order.paid"}'),{b:{ok:true,started:0,problems:['Enter Client']},s:200});
  assert.equal((await send('{')).s,400);
});
test('the editor knows what each live workflow takes, and agrees with the server',async()=>{
  const {env}=setup();await live(env,flow('Child',called,tell('x')));await live(env,flow('A',custom,tell('x')));
  const rows=(await mod.readPlatform(env,root,{kind:'library'},page)).workflows;
  assert.deepEqual(rows.map(r=>[r.name,r.mode,r.eventName,r.accepts.length]),[['A','custom','order.paid',1],['Child','called','',2]]);
  assert.deepEqual(fe.linkedTriggers().map(t=>t.trigger.mode),['called','custom']);
  assert.equal(starts.EVENTS_HOOK,mod.EVENTS_HOOK);
  for(const mode of ['webhook','form','called','custom']) assert.ok(fe.STARTED_ELSEWHERE.includes(mode));
});
