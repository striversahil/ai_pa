// The canvas stays still while a step is dragged, and right-click reflects the step's state.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {FRONTEND_SRC,bundleToFile} from './_bundle.mjs';

const load=file=>import(bundleToFile(join(FRONTEND_SRC,'integrations',file),{alias:{'@':FRONTEND_SRC}}));
const ed=await load('workflow-editor.ts'),menu=await load('workflow-menu.ts'),run=await load('workflow-run.ts'),data=await load('workflow-data.ts');
const canvas=await import(bundleToFile(join(FRONTEND_SRC,'integrations/useCanvasNodes.ts'),{alias:{'@':FRONTEND_SRC,react:join(FRONTEND_SRC,'../node_modules/react')}}));

const steps=[{id:'s',kind:'trigger',x:0,y:0},{id:'a',kind:'task',x:240,y:0},{id:'b',kind:'note',x:480,y:0}];
const size={width:196,height:90},look={selection:['a'],visual:true,runs:{},pinned:[],moved:{},sizes:{s:size,a:size,b:size}};

test('dragging one step leaves every other step untouched and keeps all sizes',()=>{
  const build=canvas.createCanvasNodes({}),before=build(steps,look);
  const during=build(steps,{...look,moved:{a:{x:300,y:40}}});
  assert.ok(during.every(n=>n.measured===size),'a node without its size disappears until measured again');
  assert.equal(during[0],before[0]);assert.equal(during[2],before[2]);
  assert.deepEqual(during[1].position,{x:300,y:40});
  assert.equal(during[1].data,before[1].data,'the moved step is not redrawn either');
  const ran=build(steps,{...look,runs:{b:{status:'success'}}});
  assert.equal(ran[0],before[0]);assert.notEqual(ran[2].data,before[2].data);
});

test('only the final position reaches the workflow',()=>{
  const moving=canvas.splitChanges([{type:'dimensions',id:'a',dimensions:size},{type:'position',id:'a',position:{x:1,y:2},dragging:true},{type:'select',id:'a',selected:true}]);
  assert.deepEqual([moving.sizes,moving.dragging,moving.kept.map(c=>c.type),moving.dropped],[{a:size},{a:{x:1,y:2}},['select'],false]);
  const done=canvas.splitChanges([{type:'position',id:'a',position:{x:1,y:2},dragging:false}]);
  assert.equal(done.dropped,true);assert.equal(done.kept.length,1);
});

test('moving a step keeps its test result; changing it does not',()=>{
  const key=nodes=>data.workflowTestKey({nodes,edges:[]},'{}');
  assert.equal(key(steps),key(steps.map(n=>({...n,x:n.x+50}))));
  assert.notEqual(key(steps),key(steps.map(n=>({...n,label:'New'}))));
});

const ids=list=>list.map(e=>e.id),find=(list,id)=>list.find(e=>e.id===id);
const state={canEdit:true,busy:false,pinned:[],onRecord:false};
test('the step menu follows the state of the step',()=>{
  const [start,task,note]=steps,on=menu.nodeMenu([task],state);
  assert.deepEqual(ids(on),['open','test','rename','toggle','pin','copy','duplicate','layout','all','clear','delete']);
  assert.ok(on.every(e=>!e.disabled));assert.equal(find(on,'toggle').label,'Deactivate');
  const off=menu.nodeMenu([{...task,disabled:true}],{...state,pinned:['a']});
  assert.equal(find(off,'toggle').label,'Activate');assert.equal(find(off,'pin').label,'Unpin output');
  const s=menu.nodeMenu([start],state);
  for(const id of ['toggle','copy','duplicate','delete']) assert.equal(find(s,id).disabled,true,`Start: ${id}`);
  assert.ok(!find(s,'open').disabled&&!find(s,'test').disabled);
  assert.equal(find(menu.nodeMenu([note],state),'test').disabled,true);
  const view=menu.nodeMenu([task],{...state,canEdit:false});
  assert.deepEqual(ids(view.filter(e=>!e.disabled)),['open','test','all','clear']);
  assert.equal(find(menu.nodeMenu([task],{...state,onRecord:true}),'pin').disabled,true);
});

test('several steps are counted without Start and switched together',()=>{
  const two=[steps[1],{...steps[1],id:'c',disabled:true}],list=menu.nodeMenu([steps[0],...two],state);
  assert.equal(find(list,'delete').label,'Delete 2 steps');assert.equal(find(list,'open'),undefined);
  assert.equal(menu.turnsOff(two),true);assert.equal(menu.turnsOff([two[1]]),false);
  assert.equal(menu.stepState({...steps[1],disabled:true},{status:'failed'},true),'Deactivated · Output pinned · Last test failed');
});

test('a step tested on its own shows its result until the workflow changes',()=>{
  const tests={a:{graphKey:'k',result:{step:{port:'next',outcome:'done',result:'ok'}}},c:{graphKey:'k',error:'No phone'},old:{graphKey:'x',error:'gone'}};
  assert.deepEqual(run.stepRuns(tests,'k','b'),{a:{status:'success'},c:{status:'failed',message:'No phone'},b:{status:'running'}});
});

test('canvas keys are extra; the older shortcuts are unchanged',()=>{
  const key=(key,more={},canvas=true)=>ed.shortcut({key,target:null,...more},canvas);
  globalThis.Element??=class {};
  assert.deepEqual(['F2','d','p','Enter'].map(k=>key(k)),['rename','toggle','pin','open']);
  assert.deepEqual(['F2','d','p','Enter'].map(k=>key(k,{},false)),[undefined,undefined,undefined,undefined]);
  assert.equal(key('S',{shiftKey:true}),'note');assert.equal(key('T',{shiftKey:true,altKey:true,code:'KeyT'}),'layout');
  assert.equal(key('d',{ctrlKey:true}),'duplicate');assert.equal(key('Delete',{},false),'delete');assert.equal(key('x',{altKey:true}),undefined);
});

test('paste lands where asked, or beside the original',()=>{
  const editor={past:[],future:[],current:{graph:{nodes:steps,edges:[]},selection:['a']}},clip=ed.copySelection(editor.current);
  const last=at=>{const n=ed.pasteClipboard(editor,clip,at).current.graph.nodes.at(-1);return [n.x,n.y];};
  assert.deepEqual(last({x:10,y:20}),[10,20]);assert.deepEqual(last(),[280,110]);
});

test('an open menu gets the keys before the canvas does',()=>{
  const hook=readFileSync(join(FRONTEND_SRC,'integrations/useWorkflowEditor.ts'),'utf8');
  assert.ok(hook.indexOf("querySelector('[role=menu]')")>0&&hook.indexOf("querySelector('[role=menu]')")<hook.indexOf('const action=shortcut(e'));
});
