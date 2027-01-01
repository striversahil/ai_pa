import { requireInput as check } from '../ap-flow/messaging/pure';
import { kolkataDayString } from '../../shared/ist-time';
import type { Data, Step } from './engine';

// Legacy input.*, output.* and ai.* variables are stored as flat keys.
export function getPath(data:Data,path:string):any {
  const key=String(path||'').replace(/^\$json\./,'').replace(/\[(\d+)\]/g,'.$1');
  if (data && Object.hasOwn(data,key)) return data[key];
  let cur:any=data;
  for (const part of key.split('.')) {
    if (!cur || typeof cur!=='object' || !Object.hasOwn(cur,part)) return undefined;
    cur=cur[part];
  }
  return cur;
}

function format(value:unknown,operation:string) {
  if(operation==='upper') return String(value).toUpperCase();
  if(operation==='lower') return String(value).toLowerCase();
  if(operation==='date') {
    const at=new Date(String(value));
    check(Number.isFinite(at.getTime()),'Expected a date');
    return kolkataDayString(at);
  }
  const operand=/^(add|multiply):\s*(-?\d+(?:\.\d+)?)$/.exec(operation);
  check(operand||operation==='number',`Unknown format “${operation}”. Use upper, lower, date, number, add:5 or multiply:2.`);
  const n=Number(value);
  check(Number.isFinite(n),'Expected a number');
  if (!operand) return n.toLocaleString('en-IN');
  const result=operand[1]==='add'?n+Number(operand[2]):n*Number(operand[2]);
  check(Number.isFinite(result),'Number out of range');
  return result;
}

// Read-only paths and a bounded formatting pipeline, never evaluated as code.
export function interpolate(text:string,data:Data) {
  const source=String(text??'');
  if(!source.includes('{{')) return source;
  const pattern=/{{([^{}]*)}}/g;
  check(!source.replace(pattern,'').includes('{{'),'Unmatched expression braces. Use {{field}}.');
  let size=0;
  return source.replace(pattern,(_,raw:string)=>{
    const [path,...operations]=raw.split('|').map(v=>v.trim());
    check(/^(?:\$json\.)?[\w-]+(?:\.[\w-]+|\[\d+\])*$/.test(path)&&operations.length<=6,`Invalid expression: {{${raw}}}. Select a field or use a dot path.`);
    let value=getPath(data,path);
    const node=/^nodes\.([\w-]+)/.exec(path)?.[1];
    if(node) check(data.nodes && Object.hasOwn(data.nodes,node),`Node ${node} has no output on this path. Check its connection and branch.`);
    check(value!==undefined,`Missing field: ${path}`);
    check(value!==null&&String(value).trim()!=='',`Empty field: ${path}`);
    check(typeof value!=='object',`Select a field inside ${path}${Array.isArray(value)?' (for example [0].id)':''}`);
    for(const op of operations) value=format(value,op);
    size+=String(value).length;
    check(size<=90000,'Expression result is too large');
    return String(value);
  });
}

export function namedOutputs(n:Step,data:Data) {
  return Object.fromEntries((n.outputs||[]).map((o:Data)=>[o.name,interpolate(o.value,data)]));
}

export function outputVars(values:Data) {
  return Object.fromEntries(Object.entries(values).map(([k,v])=>['output.'+k,v]));
}

// Only expose this node's result, never the entire accumulated execution state.
export function snapshot(nodes:Data|undefined,n:Step,output:Data) {
  return {...nodes,[n.id]:output};
}

export type Loop={node:string;items:Data[];index:number;body:string;done:string;visited?:string[]};
export function nextItem(loop:Loop,nodes:Data|undefined) {
  // A branch skipped in iteration N must not see the value from N-1.
  const remaining={...nodes};
  for(const id of loop.visited||[]) delete remaining[id];
  loop.visited=[];
  const index=++loop.index,item=loop.items[index];
  return {item,index,...(nodes?{nodes:{...remaining,[loop.node]:{item,index}}}:{})};
}
