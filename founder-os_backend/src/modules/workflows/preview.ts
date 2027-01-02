import { requireInput as check } from '../ap-flow/messaging/pure';
import { current,search } from './records';
import { interpolate,simulation,simulate,trigger,validate,type Data,type Graph,type Step } from './engine';
import { templates } from './expressions';
import { resolveRecipient } from './people';
import { calendarData } from './calendar';

function mapping(n:Step,input:Data) {
  const values=new Map<string,string>();
  function visit(path:string,value:unknown,depth=0) {
    if(depth>8||values.size>=500) return;
    if(value && typeof value==='object') {
      for(const [k,v] of Object.entries(value)) {
        if(!path&&['now','changes','timeoutChanges','outputs','ai'].includes(k)) continue;
        if(!/^[\w.-]+$/.test(k)) continue;
        visit(path?`${path}.${k}`:k,v,depth+1);
      }
    } else if(value!=null&&String(value).trim()) values.set(path,String(value).slice(0,120));
  }
  const {nodes,records,...rest}=input;
  // List each node's own fields before expanding the legacy records alias.
  // Keep later nodes visible even when a previous search returned many rows.
  for(const [id,out] of Object.entries(nodes)) {
    const record=(out as Data).records;
    visit(`nodes.${id}`,Array.isArray(record)?{...out as Data,records:record.slice(0,1)}:out);
  }
  visit('',rest);
  visit('nodes',nodes);
  if(records) visit('records',records);
  const rendered=templates(n).map(text=>{
    try {return {text,value:interpolate(text,input)};}
    catch(e:any) {return {text,error:e.message};}
  });
  return {fields:Array.from(values,([path,value])=>({path,value})),rendered};
}

// The same owner-only test command powers inline previews and whole-draft tests.
// Stop before the configured node so incomplete downstream branches are editable.
export async function testDraft(db:any,input:Data,now:Date) {
  const graph:Graph=input.graph, until=String(input.previewNode||''),ref=String(input.ref||'');
  if(!until&&!ref) return simulate(graph,input.sample);
  validate(graph,false);
  const start=trigger(graph);
  const selected=graph.nodes.find(n=>n.id===until);
  check(!until||selected,'Select a node to preview');
  const row=ref?await current(db,start,ref,now.toISOString(),now):null;
  check(!ref||row,'CRM record no longer available');
  const sample=row?{[start.source]:row,now:now.toISOString()}:input.sample;
  check(sample&&typeof sample==='object'&&!Array.isArray(sample),'Provide a JSON object or choose a CRM record');
  const walk=simulation(graph,sample,until,!!ref,input.testNode===true);
  let result=walk.next(), reads=0;
  while(!result.done) {
    const {node,now:at,state}=result.value;
    check(++reads<=10,'Preview exceeded 10 lookups. Use a smaller sample.');
    if(node.kind!=='search') {
      const employee=await resolveRecipient({DB:db},node,state);
      const headId=node.headAfter?await resolveRecipient({DB:db},{...node,recipient:'head'},state):undefined;
      result=walk.next({employee,headId,...await calendarData(db,node,state)});
      continue;
    }
    check(Number.isInteger(node.limit)&&node.limit>=1&&node.limit<=50,'Choose a search limit from 1 to 50');
    result=walk.next(await search(db,node,at,state));
  }
  const {trace,input:bindings}=result.value;
  if(selected) {
    const last=trace.at(-1);
    check(bindings,`Preview cannot reach this node. Check its connections and conditions.${last?' Last step: '+last.result:''}`);
    if(input.testNode) return {input:bindings,output:result.value.output,step:last,sends:0};
    return {preview:mapping(selected,bindings)};
  }
  return {trace,sends:0};
}
