// Dragging a field into a setting: lifts only on real movement, one target at a
// time, always tidies up, and lands exactly where the insertion point showed.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {FRONTEND_SRC,bundleToFile} from './_bundle.mjs';
globalThis.Node??={TEXT_NODE:3,ELEMENT_NODE:1};
const load=file=>import(bundleToFile(join(FRONTEND_SRC,'integrations',file),{alias:{'@':FRONTEND_SRC}}));
const {createFieldDrag,edgeScroll}=await load('workflow-drag.ts');
const dom=await load('workflow-expression-dom.ts');
const field={path:'nodes.find.records.0.email',label:'email'};

function setup() {
  const log=[];
  const box=name=>({over:(x,y)=>log.push(`${name}:over ${x},${y}`),leave:()=>log.push(`${name}:leave`),drop:f=>log.push(`${name}:drop ${f.path}`)});
  const a=box('a'),b=box('b');
  const drag=createFieldDrag(x=>x>=100&&x<200?a:x>=200&&x<300?b:undefined);
  return {drag,log};
}

test('a click or tiny movement never lifts a field',()=>{
  const {drag,log}=setup();
  drag.press(field,100,10);
  assert.equal(drag.move(102,11),false);
  assert.equal(drag.release(103,11),false);
  assert.deepEqual(log,[]);assert.equal(drag.snapshot().field,null);
});

test('dragging visits one target at a time and drops once',()=>{
  const {drag,log}=setup();
  drag.press(field,0,0);
  assert.equal(drag.move(20,0),true);
  assert.deepEqual(drag.snapshot(),{field,over:false,dropped:false});
  drag.move(150,5);assert.equal(drag.snapshot().over,true);
  drag.move(250,5);
  assert.equal(drag.release(251,6),true);
  assert.deepEqual(log,['a:over 150,5','a:leave','b:over 250,5','b:over 251,6',`b:drop ${field.path}`,'b:leave']);
  assert.deepEqual(drag.snapshot(),{field:null,over:false,dropped:true});
  drag.move(150,5);assert.equal(log.length,6,'nothing follows the pointer after a drop');
});

test('Esc and a drop outside every field change nothing',()=>{
  for(const end of [d=>d.cancel(),d=>{d.move(20,0);d.release(20,0);}]) {
    const {drag,log}=setup();
    drag.press(field,0,0);drag.move(150,5);end(drag);
    assert.deepEqual(log,['a:over 150,5','a:leave']);
    assert.deepEqual(drag.snapshot(),{field:null,over:false,dropped:false});
  }
});

test('a failing target still ends the drag',()=>{
  const drag=createFieldDrag(()=>({over(){},leave(){},drop(){throw new Error('broken');}}));
  drag.press(field,0,0);
  assert.throws(()=>drag.release(50,0),/broken/);
  assert.equal(drag.snapshot().field,null);
});

test('panes scroll only near their edges, faster closer to the edge',()=>{
  assert.equal(edgeScroll(300,100,500),0);
  assert.ok(edgeScroll(102,100,500)<edgeScroll(130,100,500)&&edgeScroll(130,100,500)<0);
  assert.ok(edgeScroll(498,100,500)>edgeScroll(470,100,500)&&edgeScroll(470,100,500)>0);
  assert.equal(edgeScroll(90,100,500),0);assert.equal(edgeScroll(600,100,500),0);
});

// The smallest DOM the offset rules need.
const text=value=>({nodeType:3,textContent:value,childNodes:[]});
const el=(childNodes,data={},rect={left:0,width:0})=>{
  const node={nodeType:1,tagName:'SPAN',dataset:data,childNodes,getBoundingClientRect:()=>rect};
  childNodes.forEach(child=>{child.parentNode=node;});return node;
};
test('a drop position maps to the saved template, never inside a chip',()=>{
  const raw='{{client}}',inner=text('client');
  const chip=el([inner],{raw},{left:50,width:40}),hi=text('Hi '),tail=text(' bye');
  const root=el([hi,chip,tail]);
  assert.equal(dom.sourceOffset(root,hi,2),2);
  assert.equal(dom.sourceOffset(root,tail,1),3+raw.length+1);
  assert.equal(dom.pointOffset(root,inner,3,55),3,'left half lands before the chip');
  assert.equal(dom.pointOffset(root,inner,3,85),3+raw.length,'right half lands after it');
  assert.equal(dom.pointOffset(root,hi,1,0),1);
});

test('settings take dragged fields through the shared drag, not native text dragging',()=>{
  const read=file=>readFileSync(join(FRONTEND_SRC,'components/integrations',file),'utf8');
  assert.match(read('WorkflowVariableField.tsx'),/useFieldDrop\(/);
  for(const file of ['WorkflowVariableField.tsx','WorkflowDataExplorer.tsx']) assert.doesNotMatch(read(file),/dataTransfer|\bdraggable\b/);
  assert.match(read('WorkflowDataExplorer.tsx'),/dragSource\(/);
  assert.match(read('WorkflowNodeEditor.tsx'),/<FieldDragChip/);
});

test('the temporary chip editor is never reused as another row after a drop',()=>{
  const src=readFileSync(join(FRONTEND_SRC,'components/integrations/WorkflowVariableField.tsx'),'utf8');
  assert.match(src,/<div key="chips"/);assert.match(src,/<div key="variable"/);
});
