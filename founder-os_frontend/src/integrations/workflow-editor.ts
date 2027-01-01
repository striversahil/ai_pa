import type { Graph,Step } from './workflows';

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
      ?value.replace(/({{\s*(?:\$json\.)?|^)(nodes|ai)\.([\w-]+)(?=\.)/g,
        (_all,prefix,kind,id)=>`${prefix}${kind}.${ids.get(id)??id}`):value);
    return {...copy,id:ids.get(n.id)!,x:n.x+40,y:n.y+110};
  });
  const edges=graph.edges.filter(e=>ids.has(e.from)&&ids.has(e.to))
    .map(e=>({...e,from:ids.get(e.from)!,to:ids.get(e.to)!}));
  return {selection:[...ids.values()],graph:{...graph,nodes:[...graph.nodes,...copies],edges:[...graph.edges,...edges]}};
}

export function shortcut(e:KeyboardEvent) {
  if(e.defaultPrevented||e.isComposing||e.altKey) return;
  if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox]')) return;
  const key=e.key.toLowerCase();
  if(e.ctrlKey||e.metaKey) {
    if(key==='z') return e.shiftKey?'redo':'undo';
    if(e.shiftKey) return;
    if(key==='y') return 'redo';
    if(key==='d') return 'duplicate';
    if(key==='a') return 'all';
  } else if(key==='backspace'||key==='delete') return 'delete';
  else if(key==='escape') return 'clear';
}
