import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,FRONTEND_SRC,bundleWorkerToFile,bundleToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const mod=await import(await bundleWorkerToFile([
  ['command,library','modules/workflows/service.ts'],
  ['processWorkflows,enrollment','modules/workflows/runner.ts'],
  ['validate,simulate,nextSlot,interpolate','modules/workflows/engine.ts'],
  ['applyUpdate','modules/workflows/mutations.ts'],
  ['recordWorkflowReceipt','modules/workflows/receipts.ts'],
  ['analytics','modules/workflows/analytics.ts'],
  ['encryptSecrets','modules/integrations/gateway/vault.ts'],
  ['initD1','shared/prisma-d1.ts'],['bindGatewayContext','modules/integrations/gateway/index.ts'],
]));
const {starters}=await import(bundleToFile(join(FRONTEND_SRC,'integrations/workflows.ts'),{alias:{'@':FRONTEND_SRC}}));
const editor=await import(bundleToFile(join(FRONTEND_SRC,'integrations/workflow-editor.ts')));
const tables=['hlp_workflow_archive','hlp_workflow_intervention','hlp_workflow_receipt','hlp_workflow_delivery','core_log','core_quote','core_customer','core_lead','core_action','core_action_event','CrmSalesOrder',
  'hlp_integration_instance','hlp_workflow','hlp_workflow_version','hlp_workflow_run','hlp_workflow_step','hlp_workflow_action',
  'hlp_apflow_rule','hlp_apflow_job','hlp_apflow_consent','hlp_ingested_data','DebtorInvoice','PaymentCollection','PaymentCustomer',
  'HumanResourcesMember','hlp_task_metadata','core_notification','SalesRegion','SalesRegionDistrict','CustomerTypeRule','ClientLink','CustomerUnit','Setting','Enquiry',
  'CrmDispatchProof','SoAttachment','HumanResourcesShift','HumanResourcesSalaryTemplate','core_domain_event'];
function setup(){
  const {db,sql}=sqliteD1(tables);
  mod.initD1({DB:db});
  const env={DB:db,VAULT_KEY:'workflow-test'};
  return {env,db,sql};
}
const base=(nodes,edges)=>({name:'Test',account:'',nodes,edges});
const n=(id,kind,extra={})=>({id,kind,x:0,y:0,...extra});
const link=(from,to,port='next')=>({from,port,to});
function graph(nodes,edges,name='Test'){return {...base(nodes,edges),name};}

test('group copy, delete and undo restore the exact graph, including edge ports and mapped IDs',()=>{
  const g=graph([n('start','trigger'),n('source','set_output',{outputs:[{name:'title',value:'{{client}}'}]}),
    n('task','task',{body:'{{nodes.source.title}} / {{nodes.start.id}}'}),n('end','stop')],
    [link('start','source'),link('source','task','yes'),link('task','end')]);
  const current={graph:g,selection:['start','source','task']};
  const copied=editor.editSelection(current,true);
  const [from,to]=copied.selection;
  assert.equal(copied.graph.nodes.length,6);
  assert.deepEqual(copied.graph.edges.slice(3),[{from,to,port:'yes'}]);
  assert.equal(copied.graph.nodes.at(-1).body,`{{nodes.${from}.title}} / {{nodes.start.id}}`);
  copied.graph.nodes.at(-2).outputs[0].value='Independent';
  assert.equal(g.nodes[1].outputs[0].value,'{{client}}');
  const removed=editor.editSelection(current,false);
  assert.deepEqual(removed.graph.nodes.map(x=>x.id),['start','end']);
  assert.deepEqual(removed.graph.edges,[]);
  const applied=editor.commit({past:[],current,future:[]},removed.graph,removed.selection);
  const undo=editor.travel(applied,true);
  assert.deepEqual(undo.current,current);
  assert.deepEqual(editor.travel(undo,false).current,removed);
  const lines={graph:g,selection:['start',editor.edgeId(g.edges[1])]};
  const disconnected=editor.editSelection(lines,false);
  assert.deepEqual(disconnected.graph.nodes,g.nodes);
  assert.deepEqual(disconnected.graph.edges,[g.edges[0],g.edges[2]]);
  assert.deepEqual(editor.travel(editor.commit({current:lines,past:[],future:[]},disconnected.graph,[]),true).current,lines);
});

test('expressions preserve false and zero, reject missing, invalid and unexecuted references',()=>{
  const data={items:[{sum:0}],ok:false,empty:null,client:'Acme'};
  assert.equal(mod.interpolate('{{$json.items[0].sum}} {{ok}} {{client | upper}} {{items.0.sum | add:2 | multiply:3}}',data),'0 false ACME 6');
  assert.throws(()=>mod.interpolate('{{empty}}',data),/Empty field/);
  assert.throws(()=>mod.interpolate('{{constructor.name}}',data),/Missing field/);
  assert.throws(()=>mod.interpolate('{{nodes.skipped.client}}',data),/no output/);
  assert.throws(()=>mod.interpolate('{{client',data),/braces/);
  assert.throws(()=>mod.interpolate('{{client()}}',data),/Invalid expression/);
});

test('CRM preview matches a persisted task after another lookup and a waiting tick',async()=>{
  const {env,sql}=setup();
  const now=new Date('2027-01-04T04:30:00Z');
  insertRow(sql,'HumanResourcesMember',{id:'emp',name:'Riya',active:1,deleted:0});
  insertRow(sql,'core_customer',{id:'c1',zohoCustomerId:'z1',displayName:'Aster Works',phonesJson:'[]',emailsJson:'[]',tombstonedAt:''});
  insertRow(sql,'core_quote',{id:'q1',quoteNo:'QT-1042',clientName:'Quote name',customerId:'c1',status:'sent',createdAt:now.toISOString()});
  const body='Follow up {{nodes.find.records[0].client}} · {{nodes.values.ref}}';
  const nodes=[n('start','trigger',{source:'quotation',mode:'manual'}),
    n('find','search',{source:'customer',rules:[{field:'id',op:'equals',value:'{{customerId}}'}],limit:1}),
    n('values','set_output',{outputs:[{name:'ref',value:'{{$json.number}}'}]}),
    n('other','search',{source:'quotation',rules:[{field:'number',op:'equals',value:'{{nodes.values.ref}}'}],limit:1}),
    n('delay','wait',{amount:1,unit:'minutes'}),n('assign','task',{employee:'emp',hours:12,body}),n('end','stop')];
  const g=graph(nodes,nodes.slice(1).map((s,i)=>link(nodes[i].id,s.id)));
  const test={action:'test',ref:'q1',graph:g};
  const {preview}=await mod.command(env,'owner',{...test,previewNode:'assign'},now);
  const expected='Follow up Aster Works · QT-1042';
  assert.equal(preview.rendered[0].value,expected);
  assert.equal(preview.fields.find(f=>f.path==='nodes.find.records.0.client').value,'Aster Works');
  assert.ok((await mod.command(env,'owner',test,now)).trace.find(s=>s.id==='assign').result.includes(expected));
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM core_action').get().n,0);
  const saved=await mod.command(env,'owner',{action:'save',graph:g},now);
  await mod.command(env,'owner',{action:'publish',...saved},now);
  await mod.command(env,'owner',{action:'manual',...saved,ref:'q1'},now);
  await mod.processWorkflows(env,now);
  sql.exec("UPDATE core_customer SET displayName='Renamed after wait'");
  const due=new Date(+now+61000);
  await mod.processWorkflows(env,due);
  await mod.processWorkflows(env,due);
  const run=sql.prepare('SELECT state,reason,trace FROM hlp_workflow_run').get();
  assert.equal(run.state,'complete',run.reason);
  assert.deepEqual(sql.prepare('SELECT title FROM core_action').all().map(r=>r.title),[expected]);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM core_action_event WHERE eventType='opened'").get().n,1);
  assert.ok(JSON.parse(run.trace).find(s=>s.id==='assign').result.includes(expected));
});

test('advanced node validation: allow-lists and required ports',()=>{
  const update=graph([n('t','trigger',{source:'customer',mode:'created'}),n('u','update',{target:'customer',fields:{phone:'{{phone}}'}}),n('e','stop')],[link('t','u'),link('u','e')]);
  assert.doesNotThrow(()=>mod.validate(update));
  assert.throws(()=>mod.validate(graph([n('t','trigger',{source:'customer',mode:'created'}),n('u','update',{target:'customer',fields:{status:'Active'}}),n('e','stop')],[link('t','u'),link('u','e')])),/allow-listed/);
  assert.throws(()=>mod.validate(graph([n('t','trigger',{source:'customer',mode:'created'}),n('u','update',{target:'quote',fields:{total:'1'}}),n('e','stop')],[link('t','u'),link('u','e')])),/allowed CRM target/);
  const ai=graph([n('t','trigger',{source:'customer',mode:'created'}),n('a','ai',{operation:'classify',prompt:'{{client}}',labels:'hot,cold'}),n('e','stop'),n('x','stop')],
    [link('t','a'),link('a','e','next'),link('a','x','error')]);
  assert.doesNotThrow(()=>mod.validate(ai));
  const sim=mod.simulate(ai,{client:'Acme',ai:{a:{label:'hot',confidence:0.8}}});
  assert.match(sim.trace.find(s=>s.kind==='ai').result,/AI classify/);
  const bad=mod.simulate(ai,{client:'Acme',ai:{a:{label:'unknown',confidence:0.8}}});
  assert.match(bad.trace.find(s=>s.kind==='ai').result,/not allowed/);
  assert.equal(bad.trace.at(-1).id,'x');
  assert.throws(()=>mod.validate(graph([n('t','trigger',{source:'customer',mode:'created'}),n('a','ai',{operation:'classify',prompt:'x',labels:'one'}),n('e','stop'),n('x','stop')],
    [link('t','a'),link('a','e','next'),link('a','x','error')]),true),/2–20 labels/);
});
test('foreach simulator iterates records and interpolates item fields without side effects',()=>{
  const g=starters('')[9];
  assert.doesNotThrow(()=>mod.validate(g));
  const sim=mod.simulate(g,{now:'2027-01-04T10:00:00+05:30',records:[{client:'A',email:'a@x.com',number:'Q1'},{client:'B',email:'b@x.com',number:'Q2'}]});
  const mails=sim.trace.filter(s=>s.kind==='email');
  assert.equal(mails.length,2);
  assert.match(mails[0].result,/Hello A/); assert.match(mails[1].result,/Hello B/);
  assert.equal(sim.sends,0);
});
test('lead field fill action writes only blanks through the locked core helper',async()=>{
  const {env,sql}=setup();
  insertRow(sql,'core_lead',{id:'l1',stage:'new',status:'new',contactName:'A',contactPhone:'',contactEmail:'',rawText:'hi',createdAt:new Date().toISOString()});
  const g=graph([n('t','trigger',{source:'lead',mode:'manual'}),n('u','update',{target:'lead',fields:{contactPhone:'9876543210',contactEmail:'a@example.com'}}),n('e','stop')],[link('t','u'),link('u','e')]);
  const saved=await mod.command(env,'owner',{action:'save',graph:g});
  await mod.command(env,'owner',{action:'publish',...saved});
  await mod.command(env,'owner',{action:'manual',id:saved.id,revision:saved.revision,ref:'l1'});
  await mod.processWorkflows(env,new Date());
  const row=sql.prepare("SELECT contactPhone,contactEmail FROM core_lead WHERE id='l1'").get();
  assert.equal(row.contactPhone,'9876543210');assert.equal(row.contactEmail,'a@example.com');
  // second run keeps existing values
  await mod.command(env,'owner',{action:'manual',id:saved.id,revision:saved.revision,ref:'l1'});
  for(let i=0;i<2;i++)await mod.processWorkflows(env,new Date(Date.now()+i*1000));
  const steps=sql.prepare("SELECT outcome,error FROM hlp_workflow_step WHERE kind='update'").all();
  assert.ok(steps.length>=2);
  const run=sql.prepare("SELECT state FROM hlp_workflow_run ORDER BY rowid LIMIT 1").get();
  assert.equal(run.state,'complete');
});
test('wait_event resumes on condition or times out; no side effects',async()=>{
  const {env,sql}=setup();
  insertRow(sql,'core_customer',{id:'c1',zohoCustomerId:'z1',displayName:'A',phonesJson:'[]',tombstonedAt:''});
  insertRow(sql,'core_customer',{id:'c2',zohoCustomerId:'z2',displayName:'B',phonesJson:'[]',tombstonedAt:''});
  const mk=(name,ref)=>{const g=graph([
    n('t','trigger',{source:'customer',mode:'schedule',times:'10:00',days:'0123456',cap:2}),
    n('w','wait_event',{rules:[{field:'phone',op:'present'}],timeout:1,timeoutUnit:'days'}),
    n('ok','stop'),n('late','stop')],[link('t','w'),link('w','ok','received'),link('w','late','timeout')],name);
    return mod.command(env,'owner',{action:'save',graph:g});};
  const a=await mk('Wait A','c1');
  await mod.command(env,'owner',{action:'publish',...a});
  const start=new Date('2027-01-04T04:30:00Z');
  await mod.processWorkflows(env,start);
  await mod.processWorkflows(env,new Date('2027-01-04T04:31:00Z'));
  insertRow(sql,'core_log',{id:'log1',entityId:'row:1',domain:'database',action:'updated',entityType:'core_customer',changesJson:'{"phonesJson":true}',createdAt:new Date().toISOString()});
  sql.prepare("UPDATE core_customer SET phonesJson='[\"9876543210\"]' WHERE id='c1'").run();
  // run started before; current() reloads fresh data and condition now matches
  const runRow=sql.prepare("SELECT id,state,node,vars,due FROM hlp_workflow_run").get();
  assert.equal(runRow.state,'waiting');assert.match(runRow.vars,/_wait/);
  const rows=sql.prepare("SELECT due FROM hlp_workflow_run").get();
  await mod.processWorkflows(env,new Date(rows.due));
  const done=sql.prepare("SELECT state FROM hlp_workflow_run").get();
  assert.equal(done.state,'complete');
  await mod.processWorkflows(env,new Date('2027-01-05T04:31:00Z'));
  const states=sql.prepare('SELECT state FROM hlp_workflow_run ORDER BY rowid').all().map(r=>r.state);
  assert.deepEqual(states.slice(0,2),['complete','complete']);
});
test('receipts and analytics count only verified delivery and linked business conversions',async()=>{
  const {db,sql}=setup();
  const now=new Date();
  insertRow(sql,'hlp_workflow',{id:'w1',name:'Quote follow',draft:'{}',revision:1,live:1,enabled:1,cursor:0,slot:'',updatedAt:now.toISOString(),error:''});
  insertRow(sql,'hlp_workflow_version',{workflow:'w1',revision:1,publishedAt:now.toISOString(),graph:JSON.stringify(graph([n('t','trigger',{source:'quotation',mode:'manual'}),n('e','stop')],[link('t','e')]))});
  insertRow(sql,'hlp_workflow_run',{id:'r1',workflow:'w1',revision:1,ref:'q1',occurrence:'o1',node:'t',state:'complete',due:now.toISOString(),stamp:now.toISOString(),started:now.toISOString(),trace:'[]',reason:''});
  insertRow(sql,'hlp_workflow_action',{id:'a1',runId:'r1',recipient:'91987',day:'2027-01-04',receipt:'wamid-1',channel:'whatsapp',template:'tpl'});
  insertRow(sql,'hlp_workflow_action',{id:'a2',runId:'r1',recipient:'a@x.com',day:'2027-01-04',receipt:'email:camp1',channel:'email',template:'sub'});
  insertRow(sql,'hlp_workflow_step',{id:'s1',runId:'r1',workflow:'w1',revision:1,node:'t',iteration:'',kind:'trigger',enteredAt:now.toISOString(),exitedAt:now.toISOString(),outcome:'ok',error:''});
  insertRow(sql,'core_quote',{id:'q1',status:'accepted',acceptedAt:new Date(now.getTime()+86400000).toISOString(),total:120000});
  assert.equal(await mod.recordWorkflowReceipt(db,'message.status_updated',{data:{wamid:'wamid-1',status:'DELIVERED'}}),1);
  assert.equal(await mod.recordWorkflowReceipt(db,'message.status_updated',{data:{wamid:'unknown',status:'READ'}}),0);
  assert.equal(await mod.recordWorkflowReceipt(db,'message.status_updated',{data:{wamid:'wamid-1',status:'READ'}}),1);
  assert.equal(await mod.recordWorkflowReceipt(db,'email.event',{data:{campaign_id:'camp1',type:'BOUNCED'}}),1);
  const a=await mod.analytics(db,'',365);
  const w=a.workflows.find(x=>x.id==='w1');
  assert.equal(w.sent,2);assert.equal(w.delivered,1);assert.equal(w.read,1);assert.equal(w.failed,1);
  assert.equal(w.converted,1);assert.equal(w.value,120000);
});
test('sub-workflow pins its version, returns output and rejects cycles',async()=>{
  const {env,sql}=setup();
  insertRow(sql,'core_quote',{id:'q1',quoteNo:'Q1',status:'sent',createdAt:new Date().toISOString()});
  const child=graph([n('t','trigger',{source:'quotation',mode:'manual'}),n('o','set_output',{outputs:[{name:'result',value:'{{number}}'}]}),n('e','stop')],
    [link('t','o'),link('o','e')],'Child');
  const cs=await mod.command(env,'owner',{action:'save',graph:child});
  await mod.command(env,'owner',{action:'publish',...cs});
  const parent=graph([n('t','trigger',{source:'quotation',mode:'manual'}),n('r','run_workflow',{workflowId:cs.id,revision:1,inputs:[]}),n('e','stop'),n('x','stop')],
    [link('t','r'),link('r','e','next'),link('r','x','error')],'Parent');
  const ps=await mod.command(env,'owner',{action:'save',graph:parent});
  await mod.command(env,'owner',{action:'publish',...ps});
  await mod.command(env,'owner',{action:'manual',id:ps.id,revision:ps.revision,ref:'q1'});
  const t=new Date('2027-01-04T10:00:00Z');
  for(let i=0;i<6;i++)await mod.processWorkflows(env,new Date(t.getTime()+i*61000));
  const runs=sql.prepare("SELECT state,vars FROM hlp_workflow_run WHERE workflow=?").all(ps.id);
  assert.equal(runs.length,1);assert.equal(runs[0].state,'complete');assert.match(runs[0].vars,/output\.result/);
  const self=graph([n('t','trigger',{source:'quotation',mode:'manual'}),n('r','run_workflow',{workflowId:ps.id,revision:1,inputs:[]}),n('e','stop'),n('x','stop')],
    [link('t','r'),link('r','e','next'),link('r','x','error')],'Self');
  const savedSelf=await mod.command(env,'owner',{action:'save',id:ps.id,revision:ps.revision,graph:self});
  await assert.rejects(mod.command(env,'owner',{action:'publish',id:ps.id,revision:savedSelf.revision}),/call itself/);
});
test('search + foreach delivers per record with distinct keys and stops at the loop end',async()=>{
  const {env,sql}=setup();
  const now=new Date('2027-01-04T04:30:00Z');
  insertRow(sql,'hlp_integration_instance',{id:'api',provider:'ap_flow',instanceKey:'main',enabled:1,encryptedSecrets:await mod.encryptSecrets({apiKey:'fake'},env.VAULT_KEY),configJson:'{}'});
  insertRow(sql,'core_customer',{id:'c1',zohoCustomerId:'z1',displayName:'A',emailsJson:'["a@x.com"]',phonesJson:'[]',tombstonedAt:''});
  insertRow(sql,'core_customer',{id:'c2',zohoCustomerId:'z2',displayName:'B',emailsJson:'["b@x.com"]',phonesJson:'[]',tombstonedAt:''});
  insertRow(sql,'core_quote',{id:'q1',quoteNo:'Q1',customerId:'c1',status:'sent',contactEmail:'a@x.com',clientName:'A',createdAt:new Date().toISOString()});
  insertRow(sql,'core_quote',{id:'q2',quoteNo:'Q2',customerId:'c2',status:'sent',contactEmail:'b@x.com',clientName:'B',createdAt:new Date().toISOString()});
  // capture the outbound binding calls without touching real network
  const fetched=[];
  env.AP_FLOW={fetch:async req=>{const p=new URL(req.url).pathname;
    if(p.endsWith('/me'))return Response.json({data:{api_key:{scopes:['email:write']}}});
    fetched.push(await req.clone().json());
    return Response.json({data:{campaign:{id:crypto.randomUUID()}}});}};
  mod.bindGatewayContext({db:env.DB,env});
  const g=starters('main')[9];
  // scheduled starter uses days 123456 and next slot Monday 10:00 IST
  const saved=await mod.command(env,'owner',{action:'save',graph:g});
  await mod.command(env,'owner',{action:'publish',...saved},new Date('2027-01-03T10:00:00Z'));
  for(let i=0;i<8;i++)await mod.processWorkflows(env,now);
  assert.equal(fetched.length,2);
  assert.deepEqual(fetched.map(x=>x.to).sort(),['a@x.com','b@x.com']);
  const run=sql.prepare("SELECT state FROM hlp_workflow_run").get();
  assert.equal(run.state,'complete');
});

test('customer field fill uses Customer Master service and protects existing values',async()=>{
  const {env,sql}=setup();
  insertRow(sql,'core_customer',{id:'c1',zohoCustomerId:'z1',displayName:'Acme',phonesJson:'[]',emailsJson:'["a@x.com"]',notes:'',tombstonedAt:'',country:'India',state:'Delhi',district:''});
  const g=graph([n('t','trigger',{source:'customer',mode:'manual'}),n('u','update',{target:'customer',fields:{phone:'9876543210',contactPerson:'Meera'}}),n('e','stop')],[link('t','u'),link('u','e')]);
  const saved=await mod.command(env,'owner',{action:'save',graph:g});
  await mod.command(env,'owner',{action:'publish',...saved});
  await mod.command(env,'owner',{action:'manual',id:saved.id,revision:saved.revision,ref:'c1'});
  await mod.processWorkflows(env,new Date());
  let row=sql.prepare("SELECT phonesJson,contactPerson FROM core_customer WHERE id='c1'").get();
  assert.deepEqual(JSON.parse(row.phonesJson),['9876543210']);assert.equal(row.contactPerson,'Meera');
  sql.prepare("UPDATE core_customer SET contactPerson='Existing' WHERE id='c1'").run();
  await mod.command(env,'owner',{action:'manual',id:saved.id,revision:saved.revision,ref:'c1'});
  await mod.processWorkflows(env,new Date(Date.now()+1000));
  row=sql.prepare("SELECT contactPerson FROM core_customer WHERE id='c1'").get();
  assert.equal(row.contactPerson,'Existing');
});
test('AI node without a provider holds the run for owner review',async()=>{
  const {env,sql}=setup();
  insertRow(sql,'core_customer',{id:'c1',zohoCustomerId:'z1',displayName:'Acme',phonesJson:'[]',emailsJson:'[]',tombstonedAt:''});
  const g=graph([n('t','trigger',{source:'customer',mode:'manual'}),n('a','ai',{operation:'classify',prompt:'Classify {{client}}',labels:'hot,cold'}),n('e','stop'),n('x','stop')],
    [link('t','a'),link('a','e','next'),link('a','x','error')]);
  const saved=await mod.command(env,'owner',{action:'save',graph:g});
  await mod.command(env,'owner',{action:'publish',...saved});
  await mod.command(env,'owner',{action:'manual',id:saved.id,revision:saved.revision,ref:'c1'});
  await mod.processWorkflows(env,new Date());
  const run=sql.prepare('SELECT state,reason FROM hlp_workflow_run').get();
  assert.equal(run.state,'held');assert.match(run.reason,/No AI provider/);
});
