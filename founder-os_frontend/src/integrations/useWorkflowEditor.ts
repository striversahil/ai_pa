import { useEffect,useRef,useState } from 'react';
import type { EdgeChange,NodeChange } from '@xyflow/react';
import { autoLayout as arrange,commit,copySelection,editSelection,pasteClipboard,shortcut,travel,type Clipboard,type Editor } from './workflow-editor';
import type { Graph } from './workflows';

export function useWorkflowEditor(initial:Graph,clear:()=>void,busy:boolean,readOnly=false,onSave?:()=>void,onFind?:()=>void) {
  const [editor,set]=useState<Editor>(()=>({past:[],future:[],current:{
    graph:initial,selection:[initial.nodes.find(n=>n.kind==='trigger')!.id],
  }}));
  const {graph,selection}=editor.current;
  const root=useRef<HTMLDivElement>(null),moving=useRef(false),clipboard=useRef<Clipboard|null>(null);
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
    const moves=changes.filter(c=>!readOnly&&c.type==='position'&&c.position);
    const picks=changes.filter(c=>c.type==='select');
    if(!moves.length&&!picks.length) return;
    const continued=moving.current;
    if(moves.length) {
      moving.current=moves.some(c=>c.type==='position'&&c.dragging);
      clear();
    }
    set(old=>{
      const selected=new Set(old.current.selection);
      for(const c of picks) if(c.selected) selected.add(c.id);else selected.delete(c.id);
      const selection=[...selected];
      const g=old.current.graph;
      const next=moves.length?{...g,nodes:g.nodes.map(n=>{
        const m=moves.find(c=>c.type==='position'&&c.id===n.id);
        return m?.type==='position'?{...n,...m.position}:n;
      })}:g;
      return moves.length&&!continued?commit(old,next,selection):{...old,current:{graph:next,selection}};
    });
  }
  useEffect(()=>{
    function onKey(e:KeyboardEvent) {
      const dialog=root.current?.closest('[role=dialog]');
      if(!dialog||dialog!==Array.from(document.querySelectorAll('[role=dialog]')).at(-1)) return;
      const action=shortcut(e);
      if(!action) {
        if(e.key==='Escape'&&e.target instanceof Element&&dialog.contains(e.target)) e.stopPropagation();
        return;
      }
      if(action==='clear'&&!selection.length) return;
      e.preventDefault();e.stopPropagation();
      if(action==='find') { onFind?.(); return; }
      if(busy||e.repeat||readOnly) return;
      if(action==='save') { onSave?.(); return; }
      if(action==='clear') select([]);
      if(action==='all') select(graph.nodes.map(n=>n.id));
      if(action==='undo'||action==='redo') history(action==='undo');
      if(action==='delete'||action==='duplicate') edit(action==='duplicate');
      if(action==='copy') { const clip=copySelection({graph,selection}); if(clip) { clipboard.current=clip; } }
      if(action==='cut') {
        const clip=copySelection({graph,selection});if(clip) clipboard.current=clip;
        if(clip) edit(false);
      }
      if(action==='paste'&&clipboard.current) {
        set(old=>pasteClipboard(old,clipboard.current!)||old);clear();
      }
    }
    window.addEventListener('keydown',onKey,true);
    return ()=>window.removeEventListener('keydown',onKey,true);
  });
  function layout() { set(old=>commit(old,arrange(old.current.graph),old.current.selection));clear(); }
  return {root,graph,selection,select,update,history,edit,change,layout,canUndo:!!editor.past.length,canRedo:!!editor.future.length};
}
