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

function asArray(value:unknown,label:string):any[] {
  if (Array.isArray(value)) return value;
  if (typeof value==='string') {
    try { const v=JSON.parse(value); if (Array.isArray(v)) return v; } catch { /* not JSON */ }
  }
  check(false,`${label} expects an array`);
}
function truthy(value:unknown):boolean {
  if (Array.isArray(value)) return value.length>0;
  if (typeof value==='string') return !['','0','false','no','null','undefined'].includes(value.trim().toLowerCase());
  return !!value;
}
function num(value:unknown):number {
  const n=Number(value);check(Number.isFinite(n),'Expected a number');return n;
}
function dateValue(value:unknown):Date {
  const at=new Date(typeof value==='number'?value:String(value));
  check(Number.isFinite(at.getTime()),'Expected a date');return at;
}
function fieldOf(row:unknown,path:string):unknown {
  return path ? getPath(row as Data,path) : row;
}
export function format(value:unknown,operation:string):any {
  if(operation.startsWith('default:')||operation.startsWith('coalesce:')) return value;
  if(operation==='trim') return String(value).trim();
  if(operation==='upper') return String(value).toUpperCase();
  if(operation==='lower') return String(value).toLowerCase();
  if(operation==='capitalize') {const t=String(value);return t?t[0].toUpperCase()+t.slice(1).toLowerCase():'';}
  if(operation==='length'||operation==='count') {
    check(typeof value==='string'||Array.isArray(value),'Expected text or an array');
    return value.length;
  }
  if(operation==='json') return JSON.stringify(value);
  if(operation==='first'||operation==='last') {
    const list=asArray(value,operation);
    return list.length?list[operation==='first'?0:list.length-1]:null;
  }
  if(operation==='unique') {
    const list=asArray(value,'unique');
    const seen=new Set<string>();
    return list.filter(row=>{const key=JSON.stringify(row);if(seen.has(key))return false;seen.add(key);return true;});
  }
  if(operation==='sort'||operation==='reverse') {
    const list=[...asArray(value,operation)];
    if(operation==='reverse') return list.reverse();
    return list.sort((a,b)=>String(a??'').localeCompare(String(b??''),undefined,{numeric:true}));
  }
  if(operation.startsWith('pluck:')) {
    const field=operation.slice(6);check(field,'Name a field to pluck');
    return asArray(value,'pluck').map(row=>fieldOf(row,field));
  }
  if(operation.startsWith('where:')) {
    // where:field=value keeps rows whose path matches a literal value.
    const [field,...rest]=operation.slice(6).split('=');const want=rest.join('=').toLowerCase();
    check(field&&rest.length,'Use where:field=value');
    return asArray(value,'where').filter(row=>String(fieldOf(row,field)??'').trim().toLowerCase()===want);
  }
  if(operation.startsWith('sum:')||operation.startsWith('avg:')||operation.startsWith('min:')||operation.startsWith('max:')) {
    const [fn,field]=operation.split(':');const list=asArray(value,fn);
    check(list.length,'Cannot aggregate an empty array');
    const nums=list.map(row=>{const n=Number(fieldOf(row,field));check(Number.isFinite(n),'Expected numeric items');return n;});
    if(fn==='sum') return nums.reduce((a,b)=>a+b,0);
    if(fn==='avg') return nums.reduce((a,b)=>a+b,0)/nums.length;
    if(fn==='min') return Math.min(...nums);
    return Math.max(...nums);
  }
  if(operation.startsWith('join:')) {
    const [,sep,...fieldParts]=operation.split(':');
    const field=fieldParts.join(':');const list=asArray(value,'join');
    return list.map(row=>String(field?fieldOf(row,field)??'':row??'')).join(sep);
  }
  if(operation.startsWith('contains:')||operation.startsWith('startsWith:')||operation.startsWith('endsWith:')||operation.startsWith('equals:')||operation.startsWith('notEquals:')) {
    const [name,...rest]=operation.split(':');const needle=rest.join(':');
    const text=Array.isArray(value)?value.join(','):String(value??'');
    if(name==='contains') return text.toLowerCase().includes(needle.toLowerCase());
    if(name==='startsWith') return text.toLowerCase().startsWith(needle.toLowerCase());
    if(name==='endsWith') return text.toLowerCase().endsWith(needle.toLowerCase());
    if(name==='equals') return text.toLowerCase()===needle.toLowerCase();
    return text.toLowerCase()!==needle.toLowerCase();
  }
  if(operation.startsWith('replace:')) {
    const rest=operation.slice(8), at=rest.indexOf(':');
    check(at>=0,'Use replace:old:new');
    return String(value??'').split(rest.slice(0,at)).join(rest.slice(at+1));
  }
  if(operation.startsWith('truncate:')) {
    const max=Number(operation.slice(9));check(Number.isInteger(max)&&max>0&&max<=50000,'Invalid truncate length');
    const text=String(value??'');return text.length>max?text.slice(0,max)+'…':text;
  }
  if(operation==='boolean') {
    if(typeof value==='boolean') return value;
    check(/^(true|false|1|0|yes|no)$/i.test(String(value)),'Expected true or false');
    return /^(true|1|yes)$/i.test(String(value));
  }
  if(operation.startsWith('if:')) {
    const [,yes='',no='']=operation.match(/^if:([^:]*):([\s\S]*)$/)||[];
    check(yes!==undefined&&no!==undefined,'Use if:yes:no');
    return truthy(value)?yes:no;
  }
  const delta=/^(days|hours|minutes|weekdays|months):(-?\d+)$/.exec(operation);
  if(delta||operation.startsWith('daysUntil:')||operation.startsWith('daysBetween:')||operation.startsWith('hoursBetween:')) {
    const at=dateValue(value);
    if(!delta) {
      const [name,...rest]=operation.split(':');const end=dateValue(rest.join(':'));
      const diff=end.getTime()-at.getTime();
      return name==='hoursBetween'?diff/3600000:diff/86400000;
    }
    const count=Number(delta[2]);
    check(Math.abs(count)<=(delta[1]==='minutes'?525600:delta[1]==='hours'?8760:3660),'Date offset too large');
    if(delta[1]==='minutes') return new Date(at.getTime()+count*60000).toISOString();
    if(delta[1]==='hours') return new Date(at.getTime()+count*3600000).toISOString();
    if(delta[1]==='days') return new Date(at.getTime()+count*86400000).toISOString();
    if(delta[1]==='months') {const next=new Date(at.getTime());next.setUTCMonth(next.getUTCMonth()+count);return next.toISOString();}
    for(let left=Math.abs(count);left;) {
      at.setUTCDate(at.getUTCDate()+Math.sign(count));
      if(![0,6].includes(new Date(kolkataDayString(at)).getUTCDay())) left--;
    }
    return at.toISOString();
  }
  if(operation==='date') return kolkataDayString(dateValue(value));
  if(operation==='weekday') return new Date(kolkataDayString(dateValue(value))).getUTCDay();
  if(operation==='round'||operation==='floor'||operation==='ceil') {
    const n=num(value);return operation==='round'?Math.round(n):operation==='floor'?Math.floor(n):Math.ceil(n);
  }
  if(operation==='number'||operation==='numeric') {
    const n=num(value);return operation==='numeric'?n:n.toLocaleString('en-IN');
  }
  const operand=/^(add|subtract|multiply|divide|modulo):\s*(-?\d+(?:\.\d+)?)$/.exec(operation);
  if(operand) {
    const n=num(value),v=Number(operand[2]);
    check(operand[1]!=='divide'||v!==0,'Cannot divide by zero');
    const result=operand[1]==='add'?n+v:operand[1]==='subtract'?n-v:operand[1]==='multiply'?n*v:operand[1]==='divide'?n/v:n%v;
    check(Number.isFinite(result),'Number out of range');return result;
  }
  check(false,`Unknown format “${operation}”. Use default, if, date, number, upper and other supported transforms.`);
}

// Read-only paths and a bounded formatting pipeline, never evaluated as code.
export function interpolate(text:string,data:Data):string {
  const source=String(text??'');
  if(!source.includes('{{')) return source;
  const pattern=/{{([^{}]*)}}/g;
  check(!/{{|}}/.test(source.replace(pattern,'')),'Unmatched expression braces. Use {{field}}.');
  let size=0;
  return source.replace(pattern,(_,raw:string)=>{
    const [rawPath,...operations]=raw.split('|').map(v=>v.trim());
    const optional=rawPath.endsWith('?');
    const path=optional?rawPath.slice(0,-1):rawPath;
    check(/^(?:\$json\.)?[\w-]+(?:\.[\w-]+|\[\d+\])*$/.test(path)&&operations.length<=10,`Invalid expression: {{${raw}}}. Select a field or use a dot path.`);
    let value=getPath(data,path);
    const node=/^nodes\.([\w-]+)/.exec(path)?.[1];
    const fallback=operations.find(op=>op.startsWith('default:')||op.startsWith('coalesce:'));
    if(fallback&&(value==null||String(value).trim()==='')) value=fallback.slice(fallback.indexOf(':')+1);
    else if(optional&&(value==null||String(value).trim()==='')) value='';
    else if(node) check(data.nodes&&Object.hasOwn(data.nodes,node),`Node ${node} has no output on this path. Check its connection and branch.`);
    check(value!==undefined,`Missing field: ${path}`);
    if(!fallback&&!optional) check(value!==null&&(Array.isArray(value)||String(value).trim()!==''),`Empty field: ${path}`);
    for(const op of operations) {
      if(op.startsWith('default:')||op.startsWith('coalesce:')) continue;
      value=format(value,op);
    }
    check(typeof value!=='object'||Array.isArray(value)&&false,`Select a field inside ${path}${Array.isArray(value)?' (for example [0].id)':''}`);
    if(value===null||value===undefined) return '';
    const rendered=typeof value==='object'?JSON.stringify(value):String(value);
    size+=rendered.length;
    check(size<=90000,'Expression result is too large');
    return rendered;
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
      for(const op of ops) check(/^(?:upper|lower|capitalize|trim|json|length|count|datetime|date|weekday|first|last|unique|sort|reverse|number|numeric|boolean|round|floor|ceil|(?:add|subtract|multiply|divide|modulo):\s*-?\d+(?:\.\d+)?|(?:days|hours|minutes|weekdays|months):-?\d+|(?:sum|avg|min|max|pluck|join|contains|startsWith|endsWith|equals|notEquals|replace|truncate|where|daysUntil|daysBetween|hoursBetween|if|default|coalesce):.+)$/.test(op),`${n.label||n.kind}: unknown format ${op}`);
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
