// Workflows started from outside the CRM (webhook) or by a colleague (form).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,FRONTEND_SRC,bundleToFile,bundleWorkerToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const mod=await import(await bundleWorkerToFile([
  ['operate,readPlatform','modules/workflows/platform.ts'],['validate,simulate','modules/workflows/engine.ts'],['INPUT_TYPES','modules/workflows/inputs.ts'],
  ['receiveCall,readLimited,CALLS_PER_MINUTE','modules/workflows/hooks.ts'],['formView,submitForm','modules/workflows/forms.ts'],
  ['registerWorkflowStartRoutes','worker/routes/workflow-starts.ts'],['drive','modules/workflows/scheduler.ts'],['initD1','shared/prisma-d1.ts'],
]));
const fe=await import(bundleToFile(join(FRONTEND_SRC,'integrations','workflow-triggers.ts'),{alias:{'@':FRONTEND_SRC}}));
const hooksFe=await import(bundleToFile(join(FRONTEND_SRC,'integrations','workflow-starts.ts'),{alias:{'@':FRONTEND_SRC}}));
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
const line=(trigger,body)=>({name:'Flow',account:'',nodes:[{id:'start',kind:'trigger',x:0,y:0,cap:2,source:'input',...trigger},
  {id:'tell',kind:'notify',x:200,y:0,employee:'p1',title:'Hi',body}],edges:[{from:'start',port:'next',to:'tell'}]});
const hook={mode:'webhook',accepts:[{name:'client',path:'customer.name',type:'text',required:true,example:'Example Ltd'},{name:'qty',path:'items[0].qty',type:'number',example:'5'}]};
const form={mode:'form',formTitle:'Site visit',formDone:'Thank you',accepts:[{name:'client',label:'Client',type:'text',required:true},{name:'kind',label:'Kind',type:'choice',options:'New, Repeat'},{name:'notes',type:'long'}]};
async function live(env,graph){
  const saved=await mod.operate(env,root,{action:'save',graph});
  await mod.operate(env,root,{action:'publish',...saved});
  return saved;
}
const address=async(env,id)=>{const h=await mod.readPlatform(env,root,{kind:'hook',id},page);return {...h,token:h.path.split('/').pop()};};
const call=(env,token,body,extra={})=>mod.receiveCall(env,{token,raw:typeof body==='string'?body:JSON.stringify(body),type:'application/json',signature:'',eventId:'',test:false,...extra},new Date());
const runs=sql=>sql.prepare('SELECT * FROM hlp_workflow_run ORDER BY rowid').all();
const told=row=>JSON.parse(row.trace).find(s=>s.id==='tell').result;
const order={customer:{name:'Acme'},items:[{qty:12}]};
const status=code=>e=>e.status===code;

test('a webhook call starts a real run at once with the chosen values',async()=>{
  const {sql,env}=setup();
  const {id}=await live(env,line(hook,'{{input.client}} wants {{input.qty}}'));
  const {token}=await address(env,id);
  const {runId}=await call(env,token,order);
  await mod.drive(env,runId,new Date());
  assert.equal(runs(sql).length,1);assert.equal(runs(sql)[0].state,'complete',runs(sql)[0].reason);
  assert.match(told(runs(sql)[0]),/Acme wants 12/);
  assert.match(JSON.parse(runs(sql)[0].trace)[0].result,/webhook/i);
});
test('the address is secret: only a hash is readable in the database and wrong ones get nothing',async()=>{
  const {sql,env}=setup();
  const {id}=await live(env,line(hook,'x')),h=await address(env,id);
  assert.ok(h.token.length>=40);assert.match(h.path,/^\/api\/webhooks\/workflow\//);assert.match(h.testPath,/^\/api\/webhooks\/workflow-test\//);
  const dump=JSON.stringify(sql.prepare('SELECT * FROM hlp_workflow_hook').all())+JSON.stringify(sql.prepare('SELECT * FROM core_log').all());
  assert.ok(!dump.includes(h.token)&&!dump.includes(h.secret));
  await assert.rejects(call(env,'nope',order),status(404));await assert.rejects(call(env,h.token+'0',order),status(404));
  await assert.rejects(mod.readPlatform(env,staff,{kind:'hook',id},page),status(403));
  await mod.operate(env,root,{action:'hook',op:'rotate',id});
  await assert.rejects(call(env,h.token,order),status(404),'the old address stops at once');
  assert.ok((await call(env,(await address(env,id)).token,order)).runId);
});
test('repeats with the same event ID start one run; calls without one are separate',async()=>{
  const {sql,env}=setup();
  const {id}=await live(env,line({...hook,eventPath:'order.id'},'x')),{token}=await address(env,id);
  assert.ok((await call(env,token,order,{eventId:'e-1'})).runId);
  assert.equal((await call(env,token,order,{eventId:'e-1'})).duplicate,true);
  assert.equal(runs(sql).length,1);
  await call(env,token,{...order,order:{id:7}});assert.equal((await call(env,token,{...order,order:{id:7}})).duplicate,true);
  await call(env,token,order);await call(env,token,order);
  assert.equal(runs(sql).length,4);
});
test('a required signature accepts hex and base64, and refuses everything else',async()=>{
  const {sql,env}=setup();
  const {id}=await live(env,line({...hook,signed:true},'x')),{token,secret}=await address(env,id),raw=JSON.stringify(order);
  const sign=(enc,key=secret)=>createHmac('sha256',key).update(raw).digest(enc);
  for(const signature of ['',sign('hex','other'),'garbage']) await assert.rejects(call(env,token,raw,{signature}),status(401));
  for(const signature of [sign('hex'),'sha256='+sign('hex'),sign('base64')]) assert.ok((await call(env,token,raw,{signature})).runId);
  await assert.rejects(call(env,token,raw+' ',{signature:sign('hex')}),status(401),'the exact body is signed');
  assert.equal(runs(sql).length,3);
});
test('bad bodies and missing values are explained and start nothing',async()=>{
  const {sql,env}=setup();
  const {id}=await live(env,line(hook,'x')),{token}=await address(env,id);
  await assert.rejects(call(env,token,'{oops'),/JSON/);
  await assert.rejects(call(env,token,{customer:{}}),/client/);
  await assert.rejects(call(env,token,{customer:{name:'A'},items:[{qty:'many'}]}),/number/);
  assert.equal(runs(sql).length,0);
  assert.ok((await call(env,token,'customer.name=Typed&x=1',{type:'application/x-www-form-urlencoded'})).runId);
});
test('calls are limited per minute and by size',async()=>{
  const {env}=setup();
  const {id}=await live(env,line(hook,'x')),{token}=await address(env,id),now=new Date('2027-01-04T05:00:10Z');
  const one=at=>mod.receiveCall(env,{token,raw:JSON.stringify(order),type:'application/json',signature:'',eventId:'',test:false},at);
  for(let i=0;i<mod.CALLS_PER_MINUTE;i++) await one(now);
  await assert.rejects(one(now),status(429));
  assert.ok((await one(new Date('2027-01-04T05:01:00Z'))).runId);
  const big=new Request('http://x/',{method:'POST',body:'a'.repeat(70000)});
  await assert.rejects(mod.readLimited(big),status(413));
  const stream=new Request('http://x/',{method:'POST',duplex:'half',body:new ReadableStream({pull(c){c.enqueue(new Uint8Array(40000));}})});
  await assert.rejects(mod.readLimited(stream),status(413),'an unannounced size is cut off too');
  assert.equal(await mod.readLimited(new Request('http://x/',{method:'POST',body:'₹5'})),'₹5');
});
test('the test address listens for one call, keeps it for the editor and starts nothing',async()=>{
  const {sql,env}=setup();
  const {id}=await mod.operate(env,root,{action:'save',graph:line(hook,'x')});
  assert.equal(await mod.readPlatform(env,root,{kind:'hook',id},page),null);
  await mod.operate(env,root,{action:'hook',op:'create',id});
  const h=await address(env,id),ping=()=>call(env,h.token,order,{test:true});
  await assert.rejects(ping(),status(409));await assert.rejects(call(env,h.token,order),status(404),'a draft has no live address');
  await mod.operate(env,root,{action:'hook',op:'listen',id});
  assert.equal((await address(env,id)).listening,true);
  await ping();await assert.rejects(ping(),status(409));
  const after=await address(env,id);
  assert.equal(after.listening,false);assert.deepEqual(after.sample.body,order);assert.equal(after.sample.signature,'missing');
  assert.equal(runs(sql).length,0);
  await mod.operate(env,root,{action:'hook',op:'listen',id});assert.equal((await address(env,id)).sample,null);
  await mod.operate(env,root,{action:'hook',op:'stop',id});await assert.rejects(ping(),status(409));
});
test('a received sample turns into ready-made fields',()=>{
  const rows=hooksFe.fieldsFromSample({customer:{name:'Acme','bad.key':1},items:[{qty:12},{qty:3}],when:'2027-01-04',ok:true,none:null,'1st':'x',story:'y'.repeat(300)});
  assert.deepEqual(rows.find(r=>r.path==='customer.name'),{name:'customer_name',path:'customer.name',label:'',type:'text',example:'Acme'});
  assert.deepEqual(rows.find(r=>r.path==='items[0].qty').type,'number');
  assert.equal(rows.find(r=>r.path==='when').type,'date');assert.equal(rows.find(r=>r.path==='ok').type,'boolean');assert.equal(rows.find(r=>r.path==='story').type,'long');
  assert.ok(!rows.some(r=>r.path.includes('bad.key')||r.path==='none'));
  mod.validate(line({...hook,accepts:rows},'{{input.customer_name}}'));
});
test('paused, archived and other workflows never answer a webhook',async()=>{
  const {env}=setup();
  const {id}=await live(env,line(hook,'x')),{token}=await address(env,id);
  await mod.operate(env,root,{action:'pause',id});await assert.rejects(call(env,token,order),status(404));
  await mod.operate(env,root,{action:'archive',id});await assert.rejects(call(env,token,order),status(404));
});
test('only the owner account can publish or resume a webhook workflow',async()=>{
  const {sql,env}=setup();
  const mine=await mod.operate(env,root,{action:'save',graph:line(hook,'x')});
  sql.prepare("UPDATE hlp_workflow SET ownerId='u1'").run();
  await assert.rejects(mod.operate(env,staff,{action:'publish',...mine}),/owner account/);
  await mod.operate(env,root,{action:'publish',...mine});await mod.operate(env,staff,{action:'pause',id:mine.id});
  await assert.rejects(mod.operate(env,staff,{action:'resume',...mine}),/owner account/);
  await assert.rejects(mod.operate(env,staff,{action:'bulk',op:'resume',ids:[mine.id]}),/owner account/);
  const f=await mod.operate(env,root,{action:'save',graph:line(form,'x')});
  sql.prepare("UPDATE hlp_workflow SET ownerId='u1' WHERE id=?").run(f.id);
  await mod.operate(env,staff,{action:'publish',...f});
});
test('a webhook cannot notify "the person who started it", a form can',async()=>{
  const {env}=setup(),to=t=>{const g=line(t,'x');g.nodes[1].recipient='actor';return g;};
  await assert.rejects(live(env,to(hook)),/named person/);await live(env,to(form));
});

const send=(env,id,input,key='key-00000001',me=staff)=>mod.submitForm(env,me,id,{input,key},new Date());
test('any signed-in colleague can fill in a live form, which starts one run',async()=>{
  const {sql,env}=setup();
  const {id}=await live(env,line(form,'{{input.client}} ({{input.kind}}) by {{input.submittedBy}}'));
  const view=await mod.formView(env,id);
  assert.equal(view.title,'Site visit');assert.deepEqual(view.fields.map(f=>f.name),['client','kind','notes']);
  assert.ok(!JSON.stringify(view).includes('tell'),'the steps are not shown to the person filling it in');
  const sent=await send(env,id,{client:'Acme',kind:'Repeat'});
  await mod.drive(env,sent.runId,new Date());
  assert.equal(sent.done,'Thank you');assert.match(told(runs(sql)[0]),/Acme \(Repeat\) by Asha/);
  await send(env,id,{client:'Acme',kind:'Repeat'});assert.equal(runs(sql).length,1,'a double click is one submission');
  await send(env,id,{client:'Acme'},'key-00000002');assert.equal(runs(sql).length,2);
});
test('form answers are checked and nobody can sign as someone else',async()=>{
  const {sql,env}=setup(),{id}=await live(env,line(form,'x'));
  await assert.rejects(send(env,id,{}),/Client/);await assert.rejects(send(env,id,{client:'A',kind:'Other'}),/Kind/);
  await assert.rejects(send(env,id,{client:'A',submittedBy:'Owner'}),/submittedBy/);
  await assert.rejects(send(env,id,{client:'A'},''),/Reload/);
  await assert.rejects(send(env,id,{client:'A'},'key-00000001',{...staff,actingAs:{id:'x'}}),status(403));
  assert.equal(runs(sql).length,0);
  await mod.operate(env,root,{action:'pause',id});
  await assert.rejects(mod.formView(env,id),status(404));await assert.rejects(send(env,id,{client:'A'}),status(404));
});
test('a form or webhook is not started by Run, Check now or the wrong door',async()=>{
  const {env}=setup(),f=await live(env,line(form,'x')),h=await live(env,line(hook,'x'));
  for(const saved of [f,h]) {
    await assert.rejects(mod.operate(env,root,{action:'manual',...saved}),/manual/);
    await assert.rejects(mod.operate(env,root,{action:'checkTrigger',...saved}),/by itself/);
  }
  await assert.rejects(send(env,h.id,{client:'A'}),status(404));
  const rows=(await mod.readPlatform(env,root,{kind:'flows'},page)).rows;
  assert.deepEqual(rows.map(r=>[r.startsBy,r.manual]).sort(),[['form',0],['webhook',0]]);
});
test('settings are checked before publishing',()=>{
  const bad=(t,re)=>assert.throws(()=>mod.validate(line(t,'x')),re);
  mod.validate(line(form,'x'));mod.validate(line({...hook,accepts:[]},'x'));
  bad({...form,accepts:[]},/field/);bad({...form,accepts:[{name:'k',type:'choice',options:'One'}]},/choices/);
  bad({...form,accepts:[{name:'submittedBy',type:'text'}]},/submittedBy/);bad({...hook,accepts:[{name:'a',path:'x'.repeat(300)}]},/path/i);
  bad({...form,formTitle:'x'.repeat(200)},/title/);
});
test('tests use the examples, and typed answers keep their type',()=>{
  const {trace}=mod.simulate(line(hook,'{{input.client}} {{input.qty.add(1)}}'),{});
  assert.match(trace[1].result,/Example Ltd 6/);assert.match(trace[0].result,/webhook/i);
  assert.match(mod.simulate(line(hook,'{{input.qty.add(1)}}'),{input:{qty:'9'}}).trace[1].result,/10/);
  assert.match(mod.simulate(line(form,'{{input.submittedBy}}'),{input:{client:'A'}}).trace[1].result,/Example person/);
});
test('the routes answer with plain messages and carry the run on afterwards',async()=>{
  const {sql,env}=setup(),{id}=await live(env,line(hook,'{{input.client}}')),{token}=await address(env,id),routes={};
  mod.registerWorkflowStartRoutes({get:(p,h)=>{routes['GET '+p]=h;},post:(p,h)=>{routes['POST '+p]=h;}});
  const post=async(path,body,headers={})=>{
    const later=[],raw=new Request('http://x/',{method:'POST',body,headers:{'content-type':'application/json',...headers}});
    const res=await routes['POST /api/webhooks/'+path]({env,req:{raw,url:raw.url,param:()=>token,header:k=>raw.headers.get(k)??undefined},set(){},get(){},json:(b,s=200)=>({b,s}),executionCtx:{waitUntil:p=>later.push(p)}});
    await Promise.all(later);return res;
  };
  const ok=await post('workflow/:token',JSON.stringify(order));
  assert.equal(ok.s,202);assert.deepEqual(Object.keys(ok.b).sort(),['ok','runId']);assert.equal(runs(sql)[0].state,'complete');
  assert.equal((await post('workflow/:token',JSON.stringify(order),{'idempotency-key':'k'})).s,202);
  assert.deepEqual(await post('workflow/:token',JSON.stringify(order),{'idempotency-key':'k'}),{b:{ok:true,duplicate:true},s:200});
  assert.equal((await post('workflow/:token','{')).s,400);assert.equal((await post('workflow-test/:token','{}')).s,409);
});
test('the editor and the server agree on field types, and the picker offers both triggers',()=>{
  assert.deepEqual(fe.START_TYPES,mod.INPUT_TYPES);
  for(const t of fe.arrivalTriggers()) assert.ok(['webhook','form'].includes(t.trigger.mode)&&t.trigger.source==='input');
  assert.ok(fe.sourceFields({fields:{}},{kind:'trigger',source:'input',mode:'form',accepts:form.accepts}).includes('input.submittedBy'));
});
