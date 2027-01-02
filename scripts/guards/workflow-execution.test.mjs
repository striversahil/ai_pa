import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,bundleWorkerToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const mod=await import(await bundleWorkerToFile([
  ['operate,readPlatform','modules/workflows/platform.ts'],['processWorkflows','modules/workflows/runner.ts'],
  ['command','modules/workflows/service.ts'],['kinds,portList,simulate','modules/workflows/engine.ts'],['initD1','shared/prisma-d1.ts'],
]));
const root={user:{id:'root'},roles:[],isRoot:true};
const req={page:1,limit:50,offset:0,q:''};
const at=min=>new Date(Date.parse('2027-01-04T05:00:00Z')+60000*min);
function setup(){
  const {sql,db}=sqliteD1(['core_log','core_quote','core_action','core_action_event','core_customer','core_notification',
    'core_domain_event','HumanResourcesMember','HumanResourcesSalaryTemplate','HumanResourcesShift','auth_user','auth_role',
    'hlp_event_rule','hlp_event_rule_action','hlp_ingested_data','auth_user_role','hlp_task_metadata','hlp_log_coverage','hlp_resolution_queue']);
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

test('foreach skips, limits and continues past failed items with collected results',async()=>{
  const {env,sql}=setup();
  insertRow(sql,'core_customer',{id:'ca',zohoCustomerId:'za',displayName:'Customer A',contactPerson:'Meera',phonesJson:'[]',emailsJson:'[]',notes:'',tombstonedAt:''});
  insertRow(sql,'core_customer',{id:'cb',zohoCustomerId:'zb',displayName:'Customer B',contactPerson:'',phonesJson:'[]',emailsJson:'[]',notes:'',tombstonedAt:''});
  insertRow(sql,'core_customer',{id:'cc',zohoCustomerId:'zc',displayName:'Customer C',contactPerson:'',phonesJson:'[]',emailsJson:'[]',notes:'skip',tombstonedAt:''});
  insertRow(sql,'core_quote',{id:'q',quoteNo:'Q1',customerId:'ca',status:'sent',total:150000,createdAt:at(0).toISOString()});
  const nodes=[
    {id:'start',kind:'trigger',x:0,y:0,source:'quotation',mode:'manual'},
    {id:'find',kind:'search',x:200,y:0,source:'customer',rules:[],limit:10,sort:'oldest'},
    {id:'each',kind:'foreach',x:400,y:0,items:'records',batchSize:1,errorPolicy:'continue',
      collect:'item.client',skipRules:[{field:'item.notes',op:'equals',value:'skip'}]},
    {id:'work',kind:'set_output',x:600,y:-80,outputs:[{name:'value',value:'{{item.contact}}'}]},
    {id:'bodyEnd',kind:'stop',x:800,y:-80},
    {id:'save',kind:'set_output',x:600,y:120,outputs:[{name:'summary',value:'{{nodes.each.succeeded}}/{{nodes.each.failed}}/{{nodes.each.skipped}}'}]},
    {id:'end',kind:'stop',x:800,y:120},
  ];
  const graph={name:'Loop policy',account:'',nodes,edges:[
    {from:'start',port:'next',to:'find'},{from:'find',port:'next',to:'each'},
    {from:'each',port:'next',to:'work'},{from:'work',port:'next',to:'bodyEnd'},
    {from:'each',port:'done',to:'save'},{from:'save',port:'next',to:'end'},
  ]};
  const saved=await publish(env,graph);
  await mod.command(env,'root',{action:'manual',...saved,ref:'q'},at(0));
  await mod.processWorkflows(env,at(0));
  await mod.processWorkflows(env,at(0));
  const run=sql.prepare('SELECT * FROM hlp_workflow_run').get();
  assert.equal(run.state,'complete',run.reason);
  const vars=JSON.parse(run.vars);
  assert.equal(vars.nodes.each.count,2);
  assert.equal(vars.nodes.each.succeeded,1);
  assert.equal(vars.nodes.each.failed,1);
  assert.equal(vars.nodes.each.skipped,1);
  assert.deepEqual(vars.nodes.each.records.map(x=>[x.ok,x.value||'',!!x.error]),[[true,'Customer A',false],[false,'',true]]);
  assert.equal(vars['output.summary'],'1/1/1');
  const trace=JSON.parse(run.trace);
  assert.equal(trace.filter(t=>t.id==='work'&&t.port==='next').length,1);
  assert.equal(trace.filter(t=>t.id==='work'&&t.port==='error').length,1);
  assert.match(trace.find(t=>t.id==='each').result,/2 items|Item 1\/2/);
});

test('nested foreach loops collect per item and restore the outer context',async()=>{
  const nodes=[
    {id:'t',kind:'trigger',x:0,y:0,source:'quotation',mode:'manual'},
    {id:'outer',kind:'foreach',x:200,y:0,items:'records',batchSize:1,collect:'nodes.inner.count'},
    {id:'inner',kind:'foreach',x:400,y:-80,items:'item.children',batchSize:1,collect:'item.v'},
    {id:'work',kind:'set_output',x:600,y:-160,outputs:[{name:'seen',value:'{{item.v}}'}]},
    {id:'innerEnd',kind:'stop',x:800,y:-160},
    {id:'itemEnd',kind:'stop',x:600,y:0},
    {id:'outerDone',kind:'set_output',x:800,y:80,outputs:[{name:'counts',value:'{{nodes.outer.records.0.value}}/{{nodes.outer.records.1.value}}'}]},
    {id:'end',kind:'stop',x:1000,y:80},
  ];
  const graph={name:'Nested loops',account:'',nodes,edges:[
    {from:'t',port:'next',to:'outer'},{from:'outer',port:'next',to:'inner'},
    {from:'inner',port:'next',to:'work'},{from:'work',port:'next',to:'innerEnd'},
    {from:'inner',port:'done',to:'itemEnd'},
    {from:'outer',port:'done',to:'outerDone'},{from:'outerDone',port:'next',to:'end'},
  ]};
  const sample={records:[{name:'A',children:[{v:1},{v:2}]},{name:'B',children:[{v:3}]}]};
  const preview=await mod.command({},'root',{action:'test',graph,sample,previewNode:'outerDone'});
  assert.equal(preview.preview.rendered[0].value,'2/1');
  const sim=mod.simulate(graph,sample);
  assert.equal(sim.trace.filter(t=>t.id==='work').length,3);
  assert.deepEqual(sim.trace.filter(t=>t.id==='outer').map(t=>t.result),['Item 1/2']);
});

test('router branches run in order, record outcomes and stay durable across a wait',async()=>{
  const {env,sql}=setup();
  insertRow(sql,'core_quote',{id:'q',quoteNo:'Q1',clientName:'Aster',status:'sent',total:150000,createdAt:at(0).toISOString()});
  const nodes=[
    {id:'start',kind:'trigger',x:0,y:0,source:'quotation',mode:'manual'},
    {id:'route',kind:'router',x:200,y:0,rules:[{field:'status',op:'equals',value:'sent'},{field:'total',op:'>=',value:'100000'}]},
    {id:'slow',kind:'wait',x:400,y:-120,amount:1,unit:'minutes'},
    {id:'slowOut',kind:'set_output',x:600,y:-120,outputs:[{name:'slow',value:'{{number}}'}]},
    {id:'slowEnd',kind:'stop',x:800,y:-120},
    {id:'fastOut',kind:'set_output',x:400,y:0,outputs:[{name:'fast',value:'{{client}}'}]},
    {id:'fastEnd',kind:'stop',x:600,y:0},
    {id:'fallback',kind:'stop',x:400,y:120},
    {id:'joinOut',kind:'set_output',x:400,y:240,outputs:[{name:'firstStatus',value:'{{nodes.route.branches.0.status}}'}]},
    {id:'joinEnd',kind:'stop',x:600,y:240},
  ];
  const graph={name:'Router join',account:'',nodes,edges:[
    {from:'start',port:'next',to:'route'},{from:'route',port:'first',to:'slow'},
    {from:'route',port:'second',to:'fastOut'},{from:'route',port:'fallback',to:'fallback'},
    {from:'route',port:'done',to:'joinOut'},{from:'slow',port:'next',to:'slowOut'},
    {from:'slowOut',port:'next',to:'slowEnd'},{from:'fastOut',port:'next',to:'fastEnd'},
    {from:'joinOut',port:'next',to:'joinEnd'},
  ]};
  const saved=await publish(env,graph);
  await mod.command(env,'root',{action:'manual',...saved,ref:'q'},at(0));
  await mod.processWorkflows(env,at(0));
  let run=sql.prepare('SELECT * FROM hlp_workflow_run').get();
  assert.equal(run.state,'waiting');
  assert.equal(run.due,at(1).toISOString());
  assert.equal(JSON.parse(run.loops).length,1);
  await mod.processWorkflows(env,at(1));
  run=sql.prepare('SELECT * FROM hlp_workflow_run').get();
  assert.equal(run.state,'complete',run.reason);
  const vars=JSON.parse(run.vars);
  assert.deepEqual(vars.nodes.route.branches.map(b=>[b.route,b.to,b.status]),[['first','slow','complete'],['second','fastOut','complete']]);
  assert.equal(vars['output.slow'],'Q1');
  assert.equal(vars['output.fast'],'Aster');
  assert.equal(vars['output.firstStatus'],'complete');
  const trace=JSON.parse(run.trace);
  assert.deepEqual(trace.filter(t=>['slowOut','fastOut','joinOut'].includes(t.id)&&t.port==='next').map(t=>t.id),['slowOut','fastOut','joinOut']);
});

test('scheduler round-robins due work across workflows and health reports recovery backlog',async()=>{
  const {env,sql}=setup();
  const g={name:'Simple',account:'',nodes:[{id:'t',kind:'trigger',x:0,y:0,source:'quotation',mode:'manual'},{id:'e',kind:'stop',x:100,y:0}],
    edges:[{from:'t',port:'next',to:'e'}]};
  for(const id of ['w1','w2']){
    insertRow(sql,'hlp_workflow',{id,name:id,draft:JSON.stringify({...g,name:id}),revision:1,live:1,enabled:1,cursor:0,slot:'',updatedAt:at(0).toISOString(),error:''});
    insertRow(sql,'hlp_workflow_version',{workflow:id,revision:1,publishedAt:at(0).toISOString(),graph:JSON.stringify({...g,name:id})});
  }
  for(let i=0;i<45;i++) insertRow(sql,'core_quote',{id:'q'+i,quoteNo:'Q'+i});
  for(let i=0;i<45;i++) insertRow(sql,'hlp_workflow_run',{id:'w1-'+i,workflow:'w1',revision:1,ref:'q'+i,occurrence:'o'+i,
    node:'t',state:'waiting',due:at(0).toISOString(),stamp:at(0).toISOString(),started:at(0).toISOString(),trace:'[]',reason:'',vars:'{}'});
  insertRow(sql,'hlp_workflow_run',{id:'w2-0',workflow:'w2',revision:1,ref:'q2',occurrence:'o2',
    node:'t',state:'waiting',due:at(5).toISOString(),stamp:at(0).toISOString(),started:at(0).toISOString(),trace:'[]',reason:'',vars:'{}'});
  insertRow(sql,'hlp_workflow_run',{id:'retry',workflow:'w1',revision:1,ref:'qr',occurrence:'or',
    node:'t',state:'waiting',due:at(600).toISOString(),stamp:at(0).toISOString(),started:at(0).toISOString(),trace:'[]',reason:'',vars:'{"__retry.t.0":1}'});
  insertRow(sql,'hlp_workflow_run',{id:'paused',workflow:'w1',revision:1,ref:'qp',occurrence:'op',
    node:'t',state:'paused',due:at(600).toISOString(),stamp:at(0).toISOString(),started:at(0).toISOString(),trace:'[]',reason:'',vars:'{}'});
  await mod.processWorkflows(env,at(10));
  assert.equal(sql.prepare("SELECT state FROM hlp_workflow_run WHERE id='w2-0'").get().state,'complete');
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM hlp_workflow_run WHERE workflow='w1' AND state='complete'").get().n,39);
  const h=await mod.readPlatform(env,root,{kind:'health'},req);
  assert.equal(h.activeWorkflows,2);
  assert.equal(h.complete,40);
  assert.equal(h.waiting,7);
  assert.equal(h.paused,1);
  assert.equal(h.retrying,1);
});

test('filter node keeps matching rows and feeds the next node',async()=>{
  const nodes=[
    {id:'t',kind:'trigger',x:0,y:0,source:'quotation',mode:'manual'},
    {id:'f',kind:'filter',x:200,y:0,items:'records',rules:[{field:'status',op:'equals',value:'sent'},{field:'total',op:'>=',value:'100000'}],join:'all'},
    {id:'out',kind:'set_output',x:400,y:0,outputs:[{name:'kept',value:'{{nodes.f.count}}/{{nodes.f.skipped}}'}]},
    {id:'e',kind:'stop',x:600,y:0},
  ];
  const graph={name:'Filter rows',account:'',nodes,edges:[
    {from:'t',port:'next',to:'f'},{from:'f',port:'next',to:'out'},{from:'out',port:'next',to:'e'},
  ]};
  const sample={records:[{id:'1',status:'sent',total:150000},{id:'2',status:'sent',total:50000},{id:'3',status:'draft',total:200000}]};
  const preview=await mod.command({},'root',{action:'test',graph,sample,previewNode:'out'});
  assert.equal(preview.preview.rendered[0].value,'1/2');
});

test('action outputs carry receipt and execution metadata for downstream nodes',async()=>{
  const {env,sql}=setup();
  insertRow(sql,'core_quote',{id:'q',quoteNo:'Q1',clientName:'Aster',status:'sent',total:150000,createdAt:at(0).toISOString()});
  const nodes=[
    {id:'start',kind:'trigger',x:0,y:0,source:'quotation',mode:'manual'},
    {id:'task',kind:'task',x:200,y:0,employee:'employee',hours:12,body:'Follow up {{number}}'},
    {id:'out',kind:'set_output',x:400,y:0,outputs:[
      {name:'receipt',value:'{{nodes.task.receipt}}'},
      {name:'taskId',value:'{{nodes.task.id}}'},
      {name:'runId',value:'{{nodes.task.meta.runId}}'},
    ]},
    {id:'end',kind:'stop',x:600,y:0},
  ];
  const graph={name:'Action metadata',account:'',nodes,edges:[
    {from:'start',port:'next',to:'task'},{from:'task',port:'next',to:'out'},{from:'out',port:'next',to:'end'},
  ]};
  const saved=await publish(env,graph);
  await mod.command(env,'root',{action:'manual',...saved,ref:'q'},at(0));
  await mod.processWorkflows(env,at(0));
  await mod.processWorkflows(env,at(0));
  const run=sql.prepare('SELECT * FROM hlp_workflow_run').get();
  assert.equal(run.state,'complete',run.reason);
  const vars=JSON.parse(run.vars);
  const task=sql.prepare("SELECT id FROM core_action WHERE title='Follow up Q1'").get();
  assert.ok(task?.id);
  assert.equal(vars['output.taskId'],task.id);
  assert.match(vars['output.receipt'],new RegExp(task.id));
  assert.equal(vars['output.runId'],run.id);
});
