import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bundleWorkerToFile } from './_bundle.mjs';
const {windows, simulate, readPolicy, deadline, obligations, claimWork, closeWork, dueAlerts, classifyFacts} = await import(await bundleWorkerToFile([
  ...['deadline','obligations','claimWork','closeWork','dueAlerts'].map(n=>[n,'modules/ops/pilot/policy.ts']),
  ...['windows','simulate','readPolicy'].map(n=>[n,'modules/ops/pilot/simulation.ts']),
  ['classifyFacts','modules/ops/pilot/preview.ts'],
]));
const minute=60000;
const policy={rule:'source',version:1,ownership:'shared',team:'p',employees:['a','b'],
  completion:'enquiry.concluded',assignment:{minutes:60,clock:'continuous',levels:[{minutes:0,recipient:'manager'}]},
  completionTime:{minutes:240,clock:'continuous',levels:[{minutes:-30,recipient:'owner'},{minutes:15,recipient:'manager'},{minutes:45,recipient:'head'}]}};
const roles={manager:'m',head:'h'};
const plan=(p=policy,cycle='first',parents={})=>obligations(p,'e',cycle,0,{},parents);
test('queue escalates once, then employee gets full allowance and assignment alerts cease',()=>{
  const [w]=plan();
  const receipts=new Set();
  assert.deepEqual(dueAlerts(w,59*minute,receipts,roles),[]);
  const [late]=dueAlerts(w,60*minute,receipts,roles);
  assert.equal(late.employee,'m');
  receipts.add(late.key);
  assert.deepEqual(dueAlerts(w,120*minute,receipts,roles),[]);
  assert.throws(()=>claimWork(w,'other',false,120*minute,{}));
  const a=claimWork(w,'a',true,120*minute,{});
  assert.equal(a.due,360*minute);
  assert.throws(()=>claimWork(a,'b',true,120*minute,{}));
  assert.equal(claimWork(a,'a',true,140*minute,{}),a);
  assert.deepEqual(dueAlerts(a,410*minute,receipts,roles).map(x=>x.employee),['a','m','h']);
  assert.throws(()=>dueAlerts(a,410*minute,receipts,{}));
  const done=closeWork(a,'a','enquiry.concluded','first',300*minute);
  assert.equal(done.finished-done.started,180*minute);
  assert.deepEqual(dueAlerts(done,420*minute,receipts,roles),[]);
});
test('independent work stays distinct through replay, manual completion and revision',()=>{
  const p={...policy,ownership:'independent',completion:'manual'};
  const [a,b]=plan(p);
  assert.notEqual(a.key,b.key);
  assert.equal(plan({...p,version:2})[0].key,a.key);
  assert.equal(closeWork(b,'a','manual','first',5),b);
  assert.equal(closeWork(a,'a','enquiry.concluded','first',5),a);
  assert.equal(closeWork(a,'a','manual','first',5).phase,'done');
  const [next]=plan(p,'revision',{a:a.key});
  assert.equal(next.parent,a.key);
  assert.notEqual(next.key,a.key);
  assert.equal(closeWork(next,'a','manual','first',5),next);
  assert.equal(closeWork(b,'m','cancel','first',5,true).phase,'cancelled');
  assert.throws(()=>plan({...policy,ownership:'named'}));
});
test('holiday and shift gaps, overlapping windows and missing calendars',()=>{
  const cal={company:[{start:0,end:60*minute},{start:30*minute,end:90*minute},{start:3000*minute,end:4000*minute}],shift:[]};
  assert.equal(deadline(0,240,'company',cal),3150*minute);
  assert.throws(()=>deadline(0,240,'shift',cal));
});
test('legacy items evidence cannot verify a new unquoted line',()=>{
  const c=[{field:'addedUnquoted',value:1},{field:'revision',value:true}];
  assert.equal(classifyFacts({items:true},c,false),'unknown');
  assert.equal(classifyFacts({version:'1',revision:false,addedUnquoted:2},c,false),'skip');
  assert.equal(classifyFacts({version:'1',revision:false,addedUnquoted:2},c,true),'match');
});

test('recheck prior selections, skip stale and duplicate work without writes',async()=>{
 const rows=[{source:'one',enquiry:'e',version:'v2'},{source:'two',enquiry:'e',version:'v2'}];
 const selection=[{source:'one',version:'v1'},{source:'one',version:'v2'},{source:'two',version:'v2'}];
 const report=await simulate({}, {policy:{...policy,employees:[]},selection},rows,0);
 assert.deepEqual(report.results.map(r=>r.status),['stale','duplicate','proposed']);
 assert.equal(report.results[2].due,3600000);
 assert.equal(report.results[2].alerts[0].recipient,'manager');
 assert.throws(()=>readPolicy({...policy,employees:[],assignment:{...policy.assignment,clock:'shift'}}));
 assert.throws(()=>readPolicy({...policy,employees:[],ownership:'named'}));
});
test('IST overnight schedule excludes Sundays and a Monday holiday',()=>{
 const at=Date.parse('2026-12-26T22:00:00+05:30');
 const days=windows(at,'22:00','06:00',new Set(['2026-12-28']));
 assert.equal(deadline(at,180,'shift',{shift:days}),Date.parse('2026-12-29T01:00:00+05:30'));
});

test('company hours belong to the preview envelope, including stale-only selections',async()=>{
 const request={policy:{...policy,employees:[],assignment:{...policy.assignment,clock:'company'}},
   open:'10:00',close:'18:00',selection:[{source:'old',version:'prior'}]};
 const report=await simulate({},request,[],0);
 assert.equal(report.results[0].status,'stale');
 await assert.rejects(simulate({}, {...request,open:'bad'},[],0));
});
