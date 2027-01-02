import type { Graph,Step } from './workflows';
import type { CanvasAction } from './workflow-menu';

export type Frame={graph:Graph;selection:string[]};
export type Editor={current:Frame;past:Frame[];future:Frame[]};
// Node IDs cannot contain colons. Keep connection selection stable across edits.
export const edgeId=(e:Graph['edges'][number])=>`${e.from}:${e.port}:${e.to}`;

export function commit(editor:Editor,graph:Graph,selection=editor.current.selection):Editor {
  const available=new Set([...graph.nodes.map(n=>n.id),...graph.edges.map(edgeId)]);
  return {current:{graph,selection:selection.filter(id=>available.has(id))},
    past:[...editor.past.slice(-39),editor.current],future:[]};
}

export function travel(editor:Editor,undo:boolean):Editor {
  const {past,current,future}=editor;
  if(undo) return past.length?{past:past.slice(0,-1),current:past[past.length-1],future:[current,...future]}:editor;
  return future.length?{past:[...past,current],current:future[0],future:future.slice(1)}:editor;
}

/** Point references at copied steps, in a bare path or anywhere inside {{ }}. */
export function remapNodes(text:string,ids:Map<string,string>):string {
  const swap=(part:string,pattern:RegExp)=>part.replace(pattern,(_all,before,kind,id)=>`${before}${kind}.${ids.get(id)??id}`);
  return swap(text,/^()(nodes|ai)\.([\w-]+)(?=\.)/).replace(/{{[^{}]*}}/g,token=>swap(token,/(\$json\.|[^\w.-])(nodes|ai)\.([\w-]+)(?=\.)/g));
}

export function editSelection({graph,selection}:Frame,duplicate:boolean):Frame|null {
  const picked=graph.nodes.filter(n=>n.kind!=='trigger'&&selection.includes(n.id));
  if(!duplicate) {
    const removed=new Set(picked.map(n=>n.id));
    const edges=graph.edges.filter(e=>!removed.has(e.from)&&!removed.has(e.to)&&!selection.includes(edgeId(e)));
    if(!removed.size&&edges.length===graph.edges.length) return null;
    return {selection:[],graph:{...graph,nodes:graph.nodes.filter(n=>!removed.has(n.id)),edges}};
  }
  if(!picked.length) return null;
  const ids=new Map(picked.map(n=>[n.id,crypto.randomUUID()]));

  // Only rewrite references within the copy. External inputs stay linked to
  // their original node and no external edges are stolen from the original.
  const copies=picked.map(n=>{
    const copy:Step=JSON.parse(JSON.stringify(n),(_,value)=>typeof value==='string'
      ?remapNodes(value,ids):value);
    return {...copy,id:ids.get(n.id)!,x:n.x+40,y:n.y+110};
  });
  const edges=graph.edges.filter(e=>ids.has(e.from)&&ids.has(e.to))
    .map(e=>({...e,from:ids.get(e.from)!,to:ids.get(e.to)!}));
  return {selection:[...ids.values()],graph:{...graph,nodes:[...graph.nodes,...copies],edges:[...graph.edges,...edges]}};
}

export type Clipboard={nodes:Step[];edges:Graph['edges']};
export function copySelection({graph,selection}:Frame):Clipboard|null {
  const picked=graph.nodes.filter(n=>n.kind!=='trigger'&&selection.includes(n.id));
  if(!picked.length) return null;
  const ids=new Set(picked.map(n=>n.id));
  return {nodes:JSON.parse(JSON.stringify(picked)),edges:graph.edges.filter(e=>ids.has(e.from)&&ids.has(e.to)).map(e=>({...e}))};
}
export function pasteClipboard(editor:Editor,clip:Clipboard,at?:{x:number;y:number}):Editor|null {
  if(!clip?.nodes?.length) return null;
  const dx=at?at.x-Math.min(...clip.nodes.map(n=>n.x)):40,dy=at?at.y-Math.min(...clip.nodes.map(n=>n.y)):110;
  const ids=new Map(clip.nodes.map(n=>[n.id,crypto.randomUUID()]));
  const copies=clip.nodes.map(n=>{
    const copy:Step=JSON.parse(JSON.stringify(n),(_,value)=>typeof value==='string'
      ?remapNodes(value,ids):value);
    return {...copy,id:ids.get(n.id)!,x:n.x+dx,y:n.y+dy};
  });
  const edges=clip.edges.map(e=>({...e,from:ids.get(e.from)??e.from,to:ids.get(e.to)??e.to}));
  const graph={...editor.current.graph,nodes:[...editor.current.graph.nodes,...copies],edges:[...editor.current.graph.edges,...edges]};
  return commit(editor,graph,[...ids.values()]);
}
export function insertOnEdge(graph:Graph,edge:Graph['edges'][number],node:Step):Graph {
  const rest=graph.edges.filter(e=>!(e.from===edge.from&&e.port===edge.port&&e.to===edge.to));
  return {...graph,nodes:[...graph.nodes,node],edges:[...rest,{from:edge.from,port:edge.port,to:node.id},{from:node.id,port:'next',to:edge.to}]};
}
export function autoLayout(graph:Graph):Graph {
  const start=graph.nodes.find(n=>n.kind==='trigger');
  if(!start) return graph;
  const depth=new Map<string,number>([[start.id,0]]);
  const queue=[start.id];
  while(queue.length) {
    const id=queue.shift()!;
    for(const e of graph.edges.filter(e=>e.from===id)) if(!depth.has(e.to)) {depth.set(e.to,(depth.get(id)||0)+1);queue.push(e.to);}
  }
  const layers=new Map<number,Step[]>();
  for(const n of graph.nodes) {
    const d=depth.get(n.id)??1;
    const layer=layers.get(d)||[];layer.push(n);layers.set(d,layer);
  }
  const positioned=new Map<string,{x:number;y:number}>();
  for(const [d,nodes] of layers) nodes.forEach((n,i)=>positioned.set(n.id,{x:d*240,y:(i-(nodes.length-1)/2)*150}));
  return {...graph,nodes:graph.nodes.map(n=>({...n,...positioned.get(n.id)}))};
}
export function renameNodeId(graph:Graph,from:string,to:string):Graph {
  if(from===to||!to||!/^[a-z0-9_-]{1,80}$/i.test(to)) throw new Error('Use a valid node ID');
  if(graph.nodes.some(n=>n.id===to)) throw new Error('That node ID already exists');
  const pattern=new RegExp(`(\\b(?:nodes|ai)\\.)${from}(?=\\.)`,'g');
  const rewritten:Graph=JSON.parse(JSON.stringify(graph),(_k,value:unknown)=>typeof value==='string'
    ?value.replace(pattern,`$1${to}`):value);
  return {
    ...rewritten,
    nodes:rewritten.nodes.map(n=>n.id===from?{...n,id:to}:n),
    edges:rewritten.edges.map(e=>({from:e.from===from?to:e.from,to:e.to===from?to:e.to,port:e.port})),
  };
}
/** `canvas` adds the single-key shortcuts of the visual canvas. */
export function shortcut(e:KeyboardEvent,canvas=false):CanvasAction|undefined {
  if(e.defaultPrevented||e.isComposing) return;
  if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox]')) return;
  const key=e.key.toLowerCase();
  if(e.altKey) return canvas&&e.shiftKey&&!e.ctrlKey&&!e.metaKey&&e.code==='KeyT'?'layout':undefined;
  if(e.ctrlKey||e.metaKey) {
    if(key==='z') return e.shiftKey?'redo':'undo';
    if(e.shiftKey) return;
    if(key==='y') return 'redo';
    if(key==='d') return 'duplicate';
    if(key==='a') return 'all';
    if(key==='c') return 'copy';
    if(key==='v') return 'paste';
    if(key==='x') return 'cut';
    if(key==='s') return 'save';
    if(key==='f') return 'find';
  } else if(key==='backspace'||key==='delete') return 'delete';
  else if(key==='escape') return 'clear';
  else if(key==='/') return 'find';
  else if(!canvas) return;
  else if(e.shiftKey) return key==='s'?'note':undefined;
  else if(key==='f2') return 'rename';
  else if(key==='d') return 'toggle';
  else if(key==='p') return 'pin';
  else if(key==='l') return 'panel';
  else if(key==='enter'&&!(e.target instanceof Element&&e.target.closest('button,a,summary,[role=separator]'))) return 'open';
}
