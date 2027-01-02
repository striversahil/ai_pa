// Test runs report each step as the engine reaches it. The canvas only ever
// shows what those events say: numbered, no stale spinners, and a failed test
// keeps every step it completed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,FRONTEND_SRC,bundleWorkerToFile,bundleToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const mod=await import(await bundleWorkerToFile([
  ['operate','modules/workflows/platform.ts'],['simulate','modules/workflows/engine.ts'],['initD1','shared/prisma-d1.ts'],['eventStream','worker/http.ts'],
]));
const ui=await import(bundleToFile(join(FRONTEND_SRC,'integrations/workflow-run.ts'),{alias:{'@':FRONTEND_SRC}}));
const root={user:{id:'root'},roles:[],isRoot:true};
const now='2027-01-04T10:00:00+05:30';
const start={id:'start',kind:'trigger',x:0,y:0,source:'quotation',mode:'manual'};
const end={id:'end',kind:'stop',x:900,y:0};
const graphOf=(nodes,edges)=>({name:'Live run',account:'',nodes:[start,...nodes,end],edges:edges.map(([from,port,to])=>({from,port,to}))});
const note=(id,body='Hello {{client}}',extra={})=>({id,kind:'notify',x:1,y:1,employee:'employee',title:'T',body,...extra});

function setup() {
  const {sql,db}=sqliteD1(['core_log','core_quote','core_action','core_customer','core_notification','HumanResourcesMember',
    'HumanResourcesSalaryTemplate','HumanResourcesShift','auth_user','auth_role','auth_user_role']);
  for(const f of ['0305_apflow_workflows','0306_workflow_advanced','0308_workflow_platform','0309_workflow_operations','0310_workflow_enterprise'])
    sql.exec(readFileSync(join(BACKEND_DIR,'migrations',f+'.sql'),'utf8'));
  const env={DB:db};mod.initD1(env);
  insertRow(sql,'HumanResourcesMember',{id:'employee',name:'employee',active:1,deleted:0});
  insertRow(sql,'core_customer',{id:'c',zohoCustomerId:'z',displayName:'Customer A',phonesJson:'[]',emailsJson:'[]',tombstonedAt:''});
  insertRow(sql,'core_quote',{id:'q',quoteNo:'Q1',customerId:'c',status:'sent',total:150000,createdAt:new Date(now).toISOString()});
  return {sql,env};
}
async function run(graph,input={sample:{now,client:'A',status:'sent'}},env=setup().env) {
  const events=[];
  const result=await mod.operate(env,root,{action:'test',graph,...input},e=>events.push(e));
  return {events,result};
}
const shape=events=>events.map(e=>e.type==='started'?`>${e.id}`:`<${e.step.id}:${e.step.port}`);

test('every step starts and finishes in order, numbered, with the connection it arrived by',async()=>{
  const graph=graphOf([{id:'if',kind:'condition',x:1,y:0,rules:[{field:'status',op:'equals',value:'sent'}]},note('n')],
    [['start','next','if'],['if','yes','n'],['if','no','end'],['n','next','end']]);
  const {events,result}=await run(graph);
  assert.deepEqual(shape(events),['>start','<start:next','>if','<if:yes','>n','<n:next','>end','<end:']);
  assert.deepEqual(events.map(e=>e.seq),events.map((_,i)=>i+1));
  assert.deepEqual(events.filter(e=>e.type==='started').map(e=>[e.from,e.port]),[[undefined,undefined],['start','next'],['if','yes'],['n','next']]);
  assert.deepEqual(result.trace,events.filter(e=>e.type==='finished').map(e=>e.step));
  assert.equal(result.failure,undefined);
  assert.deepEqual(mod.simulate(graph,{now,client:'A',status:'sent'}).trace,result.trace,'events never change the result');
});

test('routers and loops report the real connection for every branch and item',async()=>{
  const graph=graphOf([
    {id:'r',kind:'router',x:1,y:0,rules:[{field:'status',op:'present'},{field:'client',op:'present'}]},note('a'),note('b'),
    {id:'each',kind:'foreach',x:2,y:0,items:'records',batchSize:1},note('item'),{id:'done',kind:'stop',x:3,y:3},{id:'stopA',kind:'stop',x:3,y:4},{id:'stopB',kind:'stop',x:3,y:5},
  ],[['start','next','r'],['r','first','a'],['r','second','b'],['r','fallback','stopA'],['r','done','each'],['a','next','stopA'],['b','next','stopB'],
    ['each','next','item'],['item','next','done'],['each','done','end']]);
  const {events}=await run(graph,{sample:{now,client:'A',status:'sent',records:[{id:1},{id:2}]}});
  const links=events.filter(e=>e.type==='started'&&e.from).map(e=>`${e.from}.${e.port}>${e.id}`);
  for(const link of links) assert.ok(graph.edges.some(e=>`${e.from}.${e.port}>${e.to}`===link),`${link} is a real connection`);
  for(const link of ['r.first>a','r.second>b','r.done>each','each.done>end']) assert.ok(links.includes(link),link);
  assert.equal(links.filter(l=>l==='each.next>item').length,2);
});

test('a failed test keeps completed steps and names the failing one',async()=>{
  const graph=graphOf([note('ok'),{id:'w',kind:'wait',x:2,y:0,amount:1,unit:'days',anchor:'dueAt'},note('never')],
    [['start','next','ok'],['ok','next','w'],['w','next','never'],['never','next','end']]);
  const wait=graph.nodes.find(n=>n.id==='w');delete wait.anchor;
  const broken=graphOf([note('ok'),note('bad','{{missingThing}}'),note('never')],
    [['start','next','ok'],['ok','next','bad'],['bad','next','never'],['never','next','end']]);
  broken.nodes.find(n=>n.id==='bad').body='{{email}}';
  const {events,result}=await run(broken);
  assert.deepEqual(result.trace.map(s=>s.id),['start','ok','bad']);
  assert.equal(result.failure.node,'bad');assert.match(result.failure.message,/email/);
  assert.equal(events.at(-1).step.port,'error');
  assert.ok(!events.some(e=>e.id==='never'));
});

test('a failing CRM lookup fails its own step instead of losing the run',async()=>{
  const {env,sql}=setup();
  const graph=graphOf([{id:'find',kind:'search',x:1,y:0,source:'customer',rules:[],limit:10,sort:'oldest'}],
    [['start','next','find'],['find','next','end']]);
  const good=await run(graph,{ref:'q'},env);
  assert.deepEqual(good.result.trace.map(s=>s.id),['start','find','end']);
  const prepare=env.DB.prepare;let fail=false;
  env.DB.prepare=q=>{if(fail&&/core_customer/.test(q)) throw new Error('Lookup broke');return prepare(q);};
  const events=[];
  const result=await mod.operate(env,root,{action:'test',graph,ref:'q'},e=>{events.push(e);if(e.type==='started'&&e.id==='find') fail=true;});
  assert.deepEqual(result.trace.map(s=>`${s.id}:${s.port}`),['start:next','find:error']);
  assert.deepEqual(result.failure,{node:'find',message:'Lookup broke'});
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM core_notification').get().n,0);
});

test('events hide secrets, and an invalid workflow still refuses to start',async()=>{
  const graph=graphOf([note('n','Key {{password}}')],[['start','next','n'],['n','next','end']]);
  const {events}=await run(graph,{sample:{now,client:'A',password:'hunter2-secret'}}).catch(()=>({events:[]}));
  assert.ok(!JSON.stringify(events).includes('hunter2-secret'));
  await assert.rejects(run({...graph,edges:[]}));
});

test('the stream ends with one result or one error and closes',async()=>{
  const read=async r=>(await r.text()).trim().split('\n\n').map(l=>JSON.parse(l.replace(/^data: /,'')));
  const ok=mod.eventStream(async send=>{send({type:'started',seq:1});return {trace:[]};});
  assert.match(ok.headers.get('content-type'),/event-stream/);
  assert.deepEqual(await read(ok),[{type:'started',seq:1},{type:'done',result:{trace:[]}}]);
  assert.deepEqual(await read(mod.eventStream(async()=>{throw new Error('Nope');})),[{type:'error',error:'Nope'}]);
});

test('canvas state follows events, ignores stale ones and never leaves a spinner behind',()=>{
  const step=(id,port,extra={})=>({id,kind:'notify',at:now,port,result:'r',...extra});
  const play=list=>list.reduce(ui.applyEvent,ui.beginRun());
  let s=play([{type:'started',seq:1,id:'a',kind:'trigger'}]);
  assert.equal(s.nodes.a.status,'running');
  s=ui.applyEvent(s,{type:'finished',seq:2,step:step('a','next')});
  assert.equal(s.nodes.a.status,'success');
  assert.equal(ui.applyEvent(s,{type:'started',seq:1,id:'a',kind:'trigger'}),s,'a late event changes nothing');
  s=ui.applyEvent(s,{type:'started',seq:3,id:'b',kind:'notify',from:'a',port:'next'});
  assert.equal(s.current,ui.linkId('a','next','b'));assert.ok(s.crossed.includes(s.current));
  const stopped=ui.stopRun(s,'Connection lost');
  assert.equal(stopped.running,false);assert.equal(stopped.nodes.b,undefined);assert.equal(stopped.nodes.a.status,'success');
  const failed=ui.finishRun(s,{trace:[step('a','next'),step('b','error',{result:'Bad'})],failure:{node:'b',message:'Bad'}});
  assert.deepEqual([failed.nodes.b.status,failed.nodes.b.message,failed.running],['failed','Bad',false]);
  const loop=play([{type:'started',seq:1,id:'x',kind:'notify'},{type:'finished',seq:2,step:step('x','error',{result:'Item 1 failed'})},
    {type:'started',seq:3,id:'x',kind:'notify'},{type:'finished',seq:4,step:step('x','next')}]);
  assert.deepEqual([loop.nodes.x.status,loop.nodes.x.message],['failed','Item 1 failed'],'one failed item stays visible');
});
