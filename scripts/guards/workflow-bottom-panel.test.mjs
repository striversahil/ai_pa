// The bottom panel resizes, folds away and remembers; the canvas keeps the steps in view.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {FRONTEND_SRC,bundleToFile} from './_bundle.mjs';

const load=file=>import(bundleToFile(join(FRONTEND_SRC,'integrations',file),{alias:{'@':FRONTEND_SRC}}));
const p=await load('workflow-panel.ts'),ed=await load('workflow-editor.ts'),run=await load('workflow-run.ts');

test('the last size and state come back, and a damaged entry is ignored',()=>{
  assert.deepEqual(p.readPanel('{"open":true,"ratio":0.5}'),{open:true,ratio:.5});
  for(const bad of [null,'','{','null','[]','{"open":1,"ratio":0.5}','{"open":true,"ratio":0}','{"open":true,"ratio":7}','{"open":true,"ratio":null}'])
    assert.deepEqual(p.readPanel(bad),p.PANEL.initial,String(bad));
});

test('dragging follows the edge inside safe limits and folds away when held very low',()=>{
  const start={open:true,ratio:.5};
  assert.deepEqual(p.dragPanel(start,300,600),{open:true,ratio:.5});
  assert.equal(Math.round(p.dragPanel(start,590,600).ratio*600),600-p.PANEL.canvas,'the canvas always keeps some room');
  assert.ok(Math.abs(p.dragPanel(start,100,600).ratio*600-p.PANEL.min)<1e-9);
  assert.deepEqual(p.dragPanel(start,20,600),{open:false,ratio:.5},'reopens at the size before the drag');
  assert.equal(p.dragPanel({open:false,ratio:.3},240,600).open,true,'the slim bar can be pulled open');
  assert.deepEqual(p.dragPanel(start,300,0),start);
  const small=p.dragPanel(start,150,160);assert.ok(small.ratio<1,'a tiny window stays valid');
  assert.deepEqual(p.readPanel(JSON.stringify(small)),small);
});

const steps={x:0,y:0,width:1000,height:400},fit=({width,height})=>{
  const zoom=Math.min(width/1100,height/440,1.5);return {zoom,x:(width-1000*zoom)/2,y:(height-400*zoom)/2};
};
const tall={width:1200,height:700},short={width:1200,height:300};
test('a fitted workflow is fitted again, both when the panel opens and when it closes',()=>{
  const opened=p.resizeView(fit(tall),tall,short,steps,fit);
  assert.deepEqual(opened,fit(short));assert.deepEqual(p.resizeView(opened,short,tall,steps,fit),fit(tall));
});
test('a view someone chose keeps its zoom and centre, unless steps would disappear',()=>{
  const close={x:-900,y:-500,zoom:1.4};
  assert.deepEqual(p.resizeView(close,tall,short,steps,fit),{x:-900,y:-700,zoom:1.4});
  const own={x:50,y:100,zoom:.5};
  assert.deepEqual(p.resizeView(own,tall,{width:1200,height:600},steps,fit),{x:50,y:50,zoom:.5});
  assert.deepEqual(p.resizeView({x:50,y:20,zoom:.9},tall,short,steps,fit),fit(short));
});

test('L opens the panel on the visual canvas only, and the resize edge keeps its own keys',()=>{
  globalThis.Element??=class {};
  assert.equal(ed.shortcut({key:'l',target:null},true),'panel');assert.equal(ed.shortcut({key:'l',target:null}),undefined);
  assert.match(readFileSync(join(FRONTEND_SRC,'integrations/workflow-editor.ts'),'utf8'),/closest\('button,a,summary,\[role=separator\]'\)/);
});

test('the closed bar still says how the last test went',()=>{
  const ok={port:'next',outcome:'done'},bad={port:'error',outcome:'error'};
  assert.equal(run.runSummary(run.idleRun),'No test run yet');
  assert.equal(run.runSummary({...run.idleRun,running:true,trace:[ok]}),'Running · 1 step done');
  assert.equal(run.runSummary({...run.idleRun,seq:4,trace:[ok,ok]}),'Passed · 2 steps');
  assert.equal(run.runSummary({...run.idleRun,seq:4,trace:[ok,bad]}),'Failed · 1 of 2 steps');
  assert.equal(run.runSummary({...run.idleRun,seq:2,trace:[ok],failure:{node:'a',message:'No phone'}}),'Failed · No phone');
  assert.equal(run.runSummary({...run.idleRun,error:'Invalid test JSON'}),'Failed · Invalid test JSON');
});

test('the canvas is watched from the moment it appears, which is after the pop-up mounts',()=>{
  const builder=readFileSync(join(FRONTEND_SRC,'components/integrations/WorkflowBuilder.tsx'),'utf8');
  assert.match(builder,/ref=\{setCanvas\}/);assert.match(builder,/useSteadyView\(canvas,flow\)/);
  assert.match(readFileSync(join(FRONTEND_SRC,'integrations/useBottomPanel.ts'),'utf8'),/\[el,flow\]/);
});
