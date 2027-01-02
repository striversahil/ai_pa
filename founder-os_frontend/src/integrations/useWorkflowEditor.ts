import { useEffect,useRef,useState } from 'react';
import type { EdgeChange,NodeChange } from '@xyflow/react';
import { autoLayout as arrange,commit,copySelection,editSelection,pasteClipboard,shortcut,travel,type Clipboard,type Editor } from './workflow-editor';
import type { CanvasAction } from './workflow-menu';
import type { Graph,Step } from './workflows';

export function useWorkflowEditor(initial:Graph,clear:()=>void,busy:boolean,readOnly=false,onSave?:()=>void,onFind?:()=>void,
  onAction?:(action:CanvasAction,at?:{x:number;y:number})=>void) {
  const [editor,set]=useState<Editor>(()=>({past:[],future:[],current:{
    graph:initial,selection:[initial.nodes.find(n=>n.kind==='trigger')!.id],
  }}));
  const {graph,selection}=editor.current;
  const root=useRef<HTMLDivElement>(null),[clipboard,hold]=useState<Clipboard|null>(null);
  function select(ids:string[]) {
    set(old=>({...old,current:{...old.current,selection:ids}}));
  }
  function update(next:Graph,ids?:string[]) {
    if(readOnly) return;
    set(old=>commit(old,next,ids));clear();
  }
  function history(undo:boolean) {
    set(old=>travel(old,undo));clear();
  }
  function edit(duplicate:boolean) {
    const result=editSelection(editor.current,duplicate);
    if(result) update(result.graph,result.selection);
  }
  function change(changes:(NodeChange|EdgeChange)[]) {
    const moves=changes.flatMap(c=>!readOnly&&c.type==='position'&&c.position?[{id:c.id,...c.position}]:[]);
    const picks=changes.filter(c=>c.type==='select');
    if(!moves.length&&!picks.length) return;
    set(old=>{
      const selected=new Set(old.current.selection);
      for(const c of picks) if(c.selected) selected.add(c.id);else selected.delete(c.id);
      const selection=[...selected],{graph}=old.current;
      const shifted=moves.filter(m=>graph.nodes.some(n=>n.id===m.id&&(n.x!==m.x||n.y!==m.y)));
      if(!shifted.length) return {...old,current:{graph,selection}};
      // Moving steps changes no behaviour, so test results stay on the canvas.
      return commit(old,{...graph,nodes:graph.nodes.map(n=>{const m=shifted.find(m=>m.id===n.id);return m?{...n,x:m.x,y:m.y}:n;})},selection);
    });
  }
  /** Change some steps by id. Reads the newest graph, so it is safe to keep a reference to. */
  function patch(ids:string[],p:Partial<Step>) {
    if(readOnly||!ids.length) return;
    set(old=>{const {graph}=old.current;return commit(old,{...graph,nodes:graph.nodes.map(n=>ids.includes(n.id)?{...n,...p}:n)});});
    clear();
  }
  /** Everything the keyboard and the right-click menu can do to the selection. */
  function perform(action:CanvasAction,at?:{x:number;y:number}) {
    if(action==='find') {onFind?.();return;}
    if(action==='panel') {onAction?.(action);return;}
    if(action==='all') {select(graph.nodes.map(n=>n.id));return;}
    if(action==='clear') {select([]);return;}
    if(busy) return;
    if(action==='open'||action==='test'||action==='fit') {onAction?.(action,at);return;}
    if(readOnly) return;
    if(action==='save') onSave?.();
    else if(action==='undo'||action==='redo') history(action==='undo');
    else if(action==='delete'||action==='duplicate') edit(action==='duplicate');
    else if(action==='layout') layout();
    else if(action==='copy'||action==='cut') {
      const clip=copySelection({graph,selection});
      if(clip) {hold(clip);if(action==='cut') edit(false);}
    } else if(action==='paste') {
      if(clipboard) {set(old=>pasteClipboard(old,clipboard,at)||old);clear();}
    } else onAction?.(action,at);
  }
  useEffect(()=>{
    function onKey(e:KeyboardEvent) {
      const dialog=root.current?.closest('[role=dialog]');
      if(!dialog||dialog!==Array.from(document.querySelectorAll('[role=dialog]')).at(-1)) return;
      if(document.querySelector('[role=menu]')) return; // an open menu owns the keyboard
      const action=shortcut(e,!!onAction);
      if(!action) {
        if(e.key==='Escape'&&e.target instanceof Element&&dialog.contains(e.target)) e.stopPropagation();
        return;
      }
      if(action==='clear'&&!selection.length) return;
      e.preventDefault();e.stopPropagation();
      if(!e.repeat||action==='find') perform(action);
    }
    window.addEventListener('keydown',onKey,true);
    return ()=>window.removeEventListener('keydown',onKey,true);
  });
  function layout() { set(old=>commit(old,arrange(old.current.graph),old.current.selection));clear(); }
  return {root,graph,selection,select,update,history,edit,change,patch,perform,layout,canPaste:!!clipboard,canUndo:!!editor.past.length,canRedo:!!editor.future.length};
}
