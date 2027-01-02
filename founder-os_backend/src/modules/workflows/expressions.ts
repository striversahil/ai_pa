import { requireInput as check } from '../ap-flow/messaging/pure';
import { kolkataDayString } from '../../shared/ist-time';
import type { Data, Graph, Step } from './engine';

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
  if(operation.startsWith('default:')) return value;
  if(operation==='trim') return String(value).trim();
  if(operation==='length'&&(typeof value==='string'||Array.isArray(value))) return value.length;
  if(operation==='boolean') {
    check(/^(true|false|1|0)$/i.test(String(value)),'Expected true or false');
    return /^(true|1)$/i.test(String(value));
  }
  if(operation.startsWith('if:')) {
    const [,yes,no]=operation.split(':');
    check(yes&&no,'Use if:yes:no');
    return format(value,'boolean')?yes:no;
  }
  if(operation.startsWith('sum:')&&Array.isArray(value)) {
    const total=value.reduce((sum,row)=>sum+Number(getPath(row,operation.slice(4))),0);
    check(Number.isFinite(total),'Expected numeric items');
    return total;
  }
  if(operation==='json') return JSON.stringify(value);
  const delta=/^(days|minutes|weekdays):(-?\d+)$/.exec(operation);
  if(delta||operation.startsWith('daysUntil:')) {
    const at=new Date(String(value));
    check(Number.isFinite(+at),'Expected a date');
    if(!delta) {
      const end=Date.parse(operation.slice(10));check(Number.isFinite(end),'Expected an end date');
      return (end-+at)/86400000;
    }
    const count=Number(delta[2]);
    check(Math.abs(count)<=(delta[1]==='minutes'?525600:3660),'Date offset too large');
    if(delta[1]!=='weekdays') return new Date(+at+count*(delta[1]==='minutes'?60000:86400000)).toISOString();
    for(let left=Math.abs(count);left;) {
      at.setUTCDate(at.getUTCDate()+Math.sign(count));
      if(![0,6].includes(new Date(kolkataDayString(at)).getUTCDay())) left--;
    }
    return at.toISOString();
  }
  if(operation==='upper') return String(value).toUpperCase();
  if(operation==='lower') return String(value).toLowerCase();
  if(operation==='date') {
    const at=new Date(String(value));
    check(Number.isFinite(at.getTime()),'Expected a date');
    return kolkataDayString(at);
  }
  const operand=/^(add|multiply):\s*(-?\d+(?:\.\d+)?)$/.exec(operation);
  check(operand||operation==='number'||operation==='numeric',`Unknown format “${operation}”. Use upper, lower, date, number, add:5 or multiply:2.`);
  const n=Number(value);
  check(Number.isFinite(n),'Expected a number');
  if (!operand) return operation==='numeric'?n:n.toLocaleString('en-IN');
  const result=operand[1]==='add'?n+Number(operand[2]):n*Number(operand[2]);
  check(Number.isFinite(result),'Number out of range');
  return result;
}

// Read-only paths and a bounded formatting pipeline, never evaluated as code.
export function interpolate(text:string,data:Data):string {
  const source=String(text??'');
  if(!source.includes('{{')) return source;
  const pattern=/{{([^{}]*)}}/g;
  check(!/{{|}}/.test(source.replace(pattern,'')),'Unmatched expression braces. Use {{field}}.');
  let size=0;
  return source.replace(pattern,(_,raw:string)=>{
    const [path,...operations]=raw.split('|').map(v=>v.trim());
    check(/^(?:\$json\.)?[\w-]+(?:\.[\w-]+|\[\d+\])*$/.test(path)&&operations.length<=6,`Invalid expression: {{${raw}}}. Select a field or use a dot path.`);
    let value=getPath(data,path);
    const node=/^nodes\.([\w-]+)/.exec(path)?.[1];
    if(operations[0]?.startsWith('default:')&&(value==null||String(value).trim()==='')) value=operations[0].slice(8);
    else if(node) check(data.nodes && Object.hasOwn(data.nodes,node),`Node ${node} has no output on this path. Check its connection and branch.`);
    check(value!==undefined,`Missing field: ${path}`);
    check(value!==null&&(Array.isArray(value)||String(value).trim()!==''),`Empty field: ${path}`);
    for(const op of operations) value=format(value,op);
    check(typeof value!=='object',`Select a field inside ${path}${Array.isArray(value)?' (for example [0].id)':''}`);
    size+=String(value).length;
    check(size<=90000,'Expression result is too large');
    return String(value);
  });
}

export function namedOutputs(n:Step,data:Data) {
  return Object.fromEntries((n.outputs||[]).map((o:Data)=>{
    const value=interpolate(o.value,data);
    if(o.type==='json') {
      try {return [o.name,JSON.parse(value)];}catch {throw new Error(`Invalid JSON for ${o.name}`);}
    }
    return [o.name,['numeric','boolean'].includes(o.type)?format(value,o.type):value];
  }));
}

export function templates(n:Step):string[] {
  const rules=(rows:Data[]):string[]=>rows.flatMap(r=>r.rules?rules(r.rules):[r.value]);
  const texts=[n.body,n.subject,n.title,n.prompt,n.reminder,n.breach,n.escalation,n.employeePath,n.taskPath,...Object.values(n.fields||{}),
    ...(n.outputs||[]).map((o:Data)=>o.value),...(n.inputs||[]).map((o:Data)=>o.value),...rules(n.rules||[]),...rules(n.skipRules||[])];
  return [...new Set(texts.filter(s=>typeof s==='string'&&(/{{|}}/.test(s))))];
}

const contracts:Record<string,string[]>={
  task:['id','body','title','status','employee','assigneeId','dueAt','created','entityId','entityType','receipt','meta'],
  notify:['id','body','title','employee','port','receipt','meta'],sla:['due','alerts','done','ackDue','status'],
  search:['records','count','truncated'],filter:['records','count','skipped'],merge:['records','count','port'],aggregate:['records','count'],
  wait:['due'],foreach:['item','index','records','count','succeeded','failed','skipped','total','truncated'],
  condition:['port'],transition:['id','status','previous'],router:['ports','branches'],switch:['ports'],
};
export function validateReferences(g:Graph,n:Step) {
  const upstream=new Set<string>();
  function visit(id:string) {
    for(const edge of g.edges) if(edge.to===id&&!upstream.has(edge.from)) {
      upstream.add(edge.from);visit(edge.from);
      if(edge.port==='done'&&g.nodes.some(s=>s.id===edge.from&&s.kind==='router')) {
        const branch=(from:string)=>{
          for(const e of g.edges) if(e.from===from&&e.port!=='done'&&!upstream.has(e.to)) {
            upstream.add(e.to);branch(e.to);
          }
        };
        branch(edge.from);
      }
    }
  }
  visit(n.id);
  const checkPath=(path:string)=>{
    const [,id,field]=/^(?:\$json\.)?nodes\.([\w-]+)(?:\.([\w-]+))?/.exec(path)||[];
    if(!id) return;
    const source=g.nodes.find(s=>s.id===id),label=n.label||n.kind;
    check(source&&upstream.has(id),`${label}: node ${id} is missing or not upstream (${path})`);
    const keys=source.kind==='set_output'?source.outputs?.map((o:Data)=>o.name):contracts[source.kind];
    check(!keys||!field||keys.includes(field),`${label}: unknown output ${path}`);
  };
  for(const text of templates(n)) {
    const pattern=/{{([^{}]*)}}/g;
    check(!/{{|}}/.test(text.replace(pattern,'')),`${n.label||n.kind}: unmatched expression braces`);
    for(const [,raw] of text.matchAll(pattern)) {
      const [path,...ops]=raw.split('|').map(s=>s.trim());
      check(/^(?:\$json\.)?[\w-]+(?:\.[\w-]+|\[\d+\])*$/.test(path)&&ops.length<=6,`${n.label||n.kind}: invalid expression ${raw}`);
      checkPath(path);
      for(const op of ops) check(/^(?:upper|lower|trim|json|length|date|number|numeric|boolean|(?:add|multiply):-?\d+(?:\.\d+)?|(?:days|minutes|weekdays):-?\d+|(?:sum|daysUntil|if|default):.+)$/.test(op),`${n.label||n.kind}: unknown format ${op}`);
    }
  }
  function fields(rows:Data[]) {for(const r of rows) if(r.rules) fields(r.rules);else if(r.field) checkPath(r.field);}
  fields(n.rules||[]);fields(n.skipRules||[]);
  for(const key of [n.items,n.left,n.right,n.anchor,n.toField,n.phoneField]) if(key) checkPath(key);
}

export function outputVars(values:Data) {
  return Object.fromEntries(Object.entries(values).map(([k,v])=>['output.'+k,v]));
}

// Only expose this node's result, never the entire accumulated execution state.
export function snapshot(nodes:Data|undefined,n:Step,output:Data) {
  return {...nodes,[n.id]:output};
}

export type Loop={node:string;items:Data[];index:number;body:string;done:string;visited?:string[];
  routes?:string[];ports?:string[];parent?:Data;collect?:string;results?:Data[];
  errors?:string;outcome?:string;succeeded?:number;failed?:number;skipped?:number};
export function enterLoop(n:Step,items:Data[],state:Data,body:string,done:string,skipped=0):Loop {
  return {node:n.id,items,index:0,body,done,collect:n.collect,results:[],succeeded:0,failed:0,skipped,
    errors:n.errorPolicy==='continue'?'continue':'stop',
    parent:{item:state.item,index:state.index,records:state.records}};
}
export function finishItem(loop:Loop,state:Data,failure?:string) {
  const results=loop.results??=[];
  const failed=failure!==undefined;
  if(failed) loop.failed=(loop.failed||0)+1;else loop.succeeded=(loop.succeeded||0)+1;
  if(loop.routes) {
    results.push({route:loop.ports?.[loop.index]||'',to:loop.routes[loop.index],status:failed?'failed':loop.outcome||'complete',...(failed?{error:failure}:{})});
    loop.outcome=undefined;
    loop.index++;
    const done=loop.index>=loop.routes.length;
    const patch:Data=done?{nodes:{...state.nodes,[loop.node]:{ports:loop.ports||[],branches:results}}}:{};
    return {id:done?loop.done:loop.routes[loop.index],done,patch};
  }
  const entry:Data={index:loop.index,ok:!failed};
  if(loop.collect||failed) entry.item=loop.items[loop.index];
  if(failed) entry.error=failure;
  else if(loop.collect) {
    const value=getPath(state,loop.collect);
    check(value!==undefined,`Missing loop output ${loop.collect}`);
    entry.value=value;
  }
  results.push(entry);
  if(loop.index+1<loop.items.length) return {id:loop.body,done:false,patch:nextItem(loop,state.nodes)};
  const patch:Data={...loop.parent};
  const summary={records:results,count:results.length,succeeded:loop.succeeded||0,failed:loop.failed||0,skipped:loop.skipped||0};
  if(loop.collect) patch.records=results;
  patch.nodes={...state.nodes,[loop.node]:summary};
  return {id:loop.done,done:true,patch};
}
export function nextItem(loop:Loop,nodes:Data|undefined) {
  // A branch skipped in iteration N must not see the value from N-1.
  const remaining={...nodes};
  for(const id of loop.visited||[]) delete remaining[id];
  loop.visited=[];
  const index=++loop.index,item=loop.items[index];
  const progress={item,index,total:loop.items.length,succeeded:loop.succeeded||0,failed:loop.failed||0,skipped:loop.skipped||0};
  return {item,index,...(nodes?{nodes:{...remaining,[loop.node]:progress}}:{})};
}
