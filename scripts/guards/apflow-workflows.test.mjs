import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {BACKEND_DIR,FRONTEND_SRC,bundleWorkerToFile,bundleToFile} from './_bundle.mjs';
import {sqliteD1,insertRow} from './_sqlite-d1.mjs';
const engine=await import(await bundleWorkerToFile([
  ['command','modules/workflows/service.ts'],['processWorkflows','modules/workflows/runner.ts'],
  ['validate, simulate, nextSlot','modules/workflows/engine.ts'],['encryptSecrets','modules/integrations/gateway/vault.ts'],
  ['current','modules/workflows/records.ts'],['bindGatewayContext','modules/integrations/gateway/index.ts'],
]));
const {starters}=await import(bundleToFile(join(FRONTEND_SRC,'integrations/workflows.ts'),{alias:{'@':FRONTEND_SRC}}));
function database(){
  const {db,sql}=sqliteD1(['core_log','core_action','core_quote','core_customer','hlp_ingested_data','hlp_integration_instance','PaymentCustomer','DebtorInvoice','PaymentCollection']);
  sql.exec(readFileSync(join(BACKEND_DIR,'migrations/0305_apflow_workflows.sql'),'utf8'));
  sql.exec(readFileSync(join(BACKEND_DIR,'migrations/0306_workflow_advanced.sql'),'utf8'));
  sql.exec(readFileSync(join(BACKEND_DIR,'migrations/0308_workflow_platform.sql'),'utf8'));
  sql.exec(readFileSync(join(BACKEND_DIR,'migrations/0309_workflow_operations.sql'),'utf8'));
  sql.exec(readFileSync(join(BACKEND_DIR,'migrations/0310_workflow_enterprise.sql'),'utf8'));
  return {db,sql,env:{DB:db,VAULT_KEY:'workflow-test'}};
}
test('all editable starter graphs run in the same interpreter; payment routing honours thresholds and IST slots',()=>{
  for(const g of starters('main')) engine.validate(g);
  const graph=starters('main')[5];
  const branch=(overdueAmount,hour)=>engine.simulate(graph,{overdueAmount,now:`2027-01-04T${hour}:00:00+05:30`}).trace.find(s=>s.kind==='whatsapp')?.id;
  assert.equal(branch(79999,16),'n1');assert.equal(branch(80000,16),undefined);
  assert.equal(branch(80000,10),'standard');assert.equal(branch(100000,10),'premium');assert.equal(branch(0,10),undefined);
  assert.equal(engine.nextSlot(graph.nodes[0],new Date('2027-01-04T10:00:00+05:30')),'2027-01-04T10:30:00.000Z');
});
test('simulation fast-forwards without a database or network; accepted quotations exit, graph cycles fail',async()=>{
  const graph=starters('main')[2];
  const sample={now:'2027-01-04T00:00:00Z',quotation:{status:'sent',createdAt:'2027-01-04T00:00:00Z'},changes:{n0:{status:'accepted'}}};
  const {trace}=await engine.command({},'owner',{action:'test',graph,sample});
  assert.equal(trace.at(-1).at,'2027-01-07T00:00:00.000Z');assert.equal(trace.at(-1).result,'Exit condition met');
  graph.edges[2].to='n0';assert.throws(()=>engine.validate(graph),/circular/);
});
test('staging has no executor, activation or external side effects',async()=>{
  const {env}=database();env.STAGING_PROXY_SECRET='staging';
  const saved=await engine.command(env,'root',{action:'save',graph:starters('')[0]});
  await assert.rejects(engine.command(env,'root',{action:'publish',...saved}),/disabled/);
  assert.equal(await engine.processWorkflows(env,new Date()),0);
});
test('a real CRM event waits across ticks, dedupes and exits on acceptance even after draft edits',async()=>{
  const {sql,env}=database();
  const g=starters('')[2];g.nodes.splice(2,1);g.edges.pop();g.edges[1].to='end';
  const saved=await engine.command(env,'owner',{action:'save',graph:g});
  await engine.command(env,'owner',{action:'publish',...saved});
  const now=new Date('2027-01-01T10:00:00Z');
  insertRow(sql,'core_quote',{id:'q1',createdAt:now.toISOString(),status:'sent',quoteNo:'Q1'});
  for(const id of ['e1','e2']) insertRow(sql,'core_log',{id,entityId:'q1',domain:'database',action:'updated',entityType:'core_quote',changesJson:'{"status":true}',createdAt:now.toISOString()});
  const run=()=>sql.prepare('SELECT * FROM hlp_workflow_run').all();
  await engine.processWorkflows(env,now);
  assert.equal(run().length,1);assert.equal(run()[0].due,'2027-01-04T10:00:00.000Z');
  await engine.command(env,'owner',{action:'save',...saved,graph:starters('')[0]});
  sql.exec("UPDATE core_quote SET status='accepted'");
  await engine.processWorkflows(env,new Date(run()[0].due));
  assert.equal(run()[0].revision,1);assert.equal(run()[0].state,'stopped');
});
test('mock Worker binding delivers only a missing-phone customer, once, using the explicit email endpoint',async()=>{
  const {env,sql,db}=database(),now=new Date('2027-01-04T04:29:00Z'),requests=[];
  env.AP_FLOW={fetch:async req=>{
    const path=new URL(req.url).pathname;
    if(path.endsWith('/me'))return Response.json({data:{api_key:{scopes:['email:write']}}});
    requests.push([path,await req.json()]);return Response.json({data:{campaign:{id:'test-only'}}});
  }};
  insertRow(sql,'hlp_integration_instance',{id:'api',provider:'ap_flow',instanceKey:'main',enabled:1,encryptedSecrets:await engine.encryptSecrets({apiKey:'fake'},env.VAULT_KEY),configJson:'{}'});
  for(const id of ['missing','present'])insertRow(sql,'core_customer',{id,zohoCustomerId:id,displayName:id,emailsJson:`["${id}@example.com"]`,phonesJson:id==='missing'?'[]':'["9876543210"]'});
  engine.bindGatewayContext({db,env});
  const saved=await engine.command(env,'owner',{action:'save',graph:starters('main')[4]});
  await engine.command(env,'owner',{action:'publish',...saved},now);
  await engine.processWorkflows(env,now);assert.equal(requests.length,0);
  const tick=new Date('2027-01-04T04:30:00Z');
  await Promise.all([engine.processWorkflows(env,tick),engine.processWorkflows(env,tick)]);
  assert.equal(requests.length,1);assert.match(requests[0][0],/email\/targeted$/);assert.equal(requests[0][1].to,'missing@example.com');
});
