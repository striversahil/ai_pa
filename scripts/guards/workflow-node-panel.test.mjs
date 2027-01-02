// The step panel: what it offers, how search ranks, and how a picked step joins the workflow.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {FRONTEND_SRC,bundleToFile,bundleWorkerToFile} from './_bundle.mjs';
const load=file=>import(bundleToFile(join(FRONTEND_SRC,'integrations',file),{alias:{'@':FRONTEND_SRC}}));
const cat=await load('workflow-catalog.ts'),trig=await load('workflow-triggers.ts'),ui=await load('workflows.ts');
const be=await import(await bundleWorkerToFile([['validate,sources,fieldList','modules/workflows/engine.ts'],['businessEvents','modules/workflows/events.ts'],['AI_OPS,kinds,STAGE_FIELDS','modules/workflows/registry.ts'],['INTERVALS','modules/workflows/schedule.ts'],['INPUT_TYPES','modules/workflows/inputs.ts']]));
const library={root:true,sandbox:false,ops:[],employees:[],workflows:[],updates:{},businessEvents:be.businessEvents,stages:be.STAGE_FIELDS,
  fields:Object.fromEntries(Object.keys(be.sources).map(s=>[s,be.fieldList(s)]))};
const main=cat.mainShelf(library,'quotation'),all=cat.searchShelf(main,'');

test('every step the engine knows can be added, WhatsApp, campaign, email and AI included',()=>{
  const offered=new Set(all.filter(e=>e.kind).map(e=>e.kind));
  assert.deepEqual(be.kinds.filter(k=>k!=='trigger'&&!offered.has(k)),[]);
  assert.deepEqual(all.filter(e=>e.kind==='ai').map(e=>e.config.operation).sort(),[...be.AI_OPS].sort());
  assert.equal(new Set(all.map(e=>e.key)).size,all.length,'keys are unique');
  for(const file of ['components/integrations/WorkflowBuilder.tsx','components/integrations/Workflows.tsx','integrations/workflows.ts'])
    assert.doesNotMatch(readFileSync(join(FRONTEND_SRC,file),'utf8'),/crmNode|crmGraph|crmOnly/);
});
test('every trigger offered is one the engine accepts',()=>{
  const triggers=all.filter(e=>e.trigger);
  assert.ok(triggers.length>30);
  for(const e of triggers) {
    const g=trig.setTrigger(ui.starters('')[0],e.trigger);
    assert.doesNotThrow(()=>be.validate(g),e.title);
    assert.ok(trig.triggerTitle(g.nodes[0])&&!/undefined/.test(trig.triggerTitle(g.nodes[0])+trig.triggerText(g.nodes[0])),e.title);
  }
  assert.ok(triggers.some(e=>e.trigger.source==='inbox'));
  assert.deepEqual(trig.START_TYPES,be.INPUT_TYPES);assert.deepEqual(trig.INTERVALS,be.INTERVALS);
  const stages=triggers.filter(e=>e.trigger.mode==='changed').map(e=>`${e.trigger.source}.${e.trigger.field}`);
  assert.deepEqual(stages.sort(),Object.entries(be.STAGE_FIELDS).flatMap(([s,f])=>f.map(x=>`${s}.${x}`)).sort(),'a stage that is never recorded would never fire');
});
test('schedules and stage moves say what they do',()=>{
  const t=x=>({id:'s',kind:'trigger',...x}),timed=trig.timedTriggers().map(c=>t(c.trigger));
  assert.deepEqual(timed.map(trig.triggerTitle),Array(3).fill('On a schedule'));
  assert.deepEqual(timed.map(trig.triggerText),['10:00 IST','Every hour','Day 1 at 10:00 IST']);
  assert.equal(trig.triggerText(t({source:'quotation',mode:'schedule',times:'10:00,16:00'})),'10:00, 16:00 IST · quotations');
  const move=x=>trig.triggerTitle(t({source:'enquiry',mode:'changed',field:'rateStatus',...x}));
  assert.equal(move({}),'When enquiry rate status changes');
  assert.equal(move({fromValue:'pending',toValue:'quoted'}),'When enquiry rate status moves from pending to quoted');
  assert.equal(move({toValue:'quoted'}),'When enquiry rate status moves to quoted');
});
test('changing the trigger keeps its place and connections and drops old settings',()=>{
  const g=ui.starters('')[1],next=trig.setTrigger(g,trig.manualTriggers()[0].trigger);
  assert.equal(next.nodes[0].id,g.nodes[0].id);assert.equal(next.edges,g.edges);assert.equal(next.nodes[0].rules,undefined);
});
test('search finds steps by other names and puts the closest first',()=>{
  const first=q=>cat.searchShelf(main,q)[0]?.key;
  assert.equal(first('whatsapp'),'whatsapp');
  assert.ok(cat.searchShelf(main,'whatsapp').some(e=>e.key==='campaign')&&cat.searchShelf(main,'whatsapp').some(e=>e.key==='inbox'));
  assert.ok(cat.searchShelf(main,'loop').some(e=>e.key==='foreach'));assert.equal(first('wait'),'wait');
  assert.ok(['custom','send_event'].includes(first('custom event')),'an exact phrase beats words found in the description');
  assert.equal(cat.searchShelf(main,'zzz').length,0);
});
test('people without full access cannot change the trigger or call other workflows',()=>{
  const list=cat.searchShelf(cat.mainShelf({...library,root:false},'work'),'');
  assert.ok(!list.some(e=>e.trigger||e.kind==='run_workflow'||e.kind==='task'));
});
test('a step added after another is connected, in its own lane and never on top of a step',()=>{
  let g=trig.blankGraph();
  assert.deepEqual(cat.spotAfter(g,[]),{from:'start',port:'next'});
  g=cat.addAfter(g,cat.spotAfter(g,[]),ui.makeStep('condition','c',0,0));
  assert.deepEqual(g.edges,[{from:'start',port:'next',to:'c'}]);assert.equal(cat.openPorts(g).c,'yes,no');
  g=cat.addAfter(g,{from:'c',port:'yes'},ui.makeStep('notify','a',0,0));
  g=cat.addAfter(g,{from:'c',port:'no'},ui.makeStep('notify','b',0,0));
  const at=id=>g.nodes.find(n=>n.id===id);
  assert.ok(at('b').y-at('a').y>=130);assert.equal(cat.openPorts(g).c,'');assert.equal(cat.spotAfter(g,['c']),undefined);
  assert.equal(cat.addAfter(g,{from:'a',port:'next'},ui.makeStep('note','n',5,5)).edges.length,g.edges.length);
});
test('a messaging step picks up the AP Flow connection; a chosen one is kept',()=>{
  const g={...trig.blankGraph(),nodes:[...trig.blankGraph().nodes,ui.makeStep('whatsapp','w',0,0)]};
  assert.equal(cat.withConnection(g,['main']).account,'main');assert.equal(cat.withConnection({...g,account:'two'},['main']).account,'two');
  assert.equal(cat.withConnection(trig.blankGraph(),['main']).account,'');
});
test('start fields are offered to later steps',()=>{
  const t={id:'s',kind:'trigger',source:'input',accepts:[{name:'qty'}]};
  assert.deepEqual(trig.sourceFields(library,t),['slot','weekday','input.qty']);
  assert.ok(trig.sourceFields(library,{...t,source:'quotation'}).includes('number'));
  assert.equal(trig.recordName('input:x'),'No CRM record');
});
test('a past run shows failures, but not a retry that later worked',async()=>{
  const {traceRuns}=await load('workflow-run.ts');
  const s=(id,outcome,port='next')=>({id,kind:'email',at:'',result:outcome,outcome,port});
  assert.equal(traceRuns([s('a','retrying','error'),s('a','ok')]).a.status,'success');
  assert.equal(traceRuns([s('a','retrying','error')]).a.status,'failed');
  assert.equal(traceRuns([s('a','error','error'),s('a','ok')]).a.status,'failed');
});
