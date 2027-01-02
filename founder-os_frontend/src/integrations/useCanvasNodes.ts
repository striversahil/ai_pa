import { useMemo,useState } from 'react';
import type { Node,NodeChange } from '@xyflow/react';
import type { Graph,Step } from './workflows';
import type { NodeRun } from './workflow-run';

// Turns workflow steps into React Flow nodes without disturbing the canvas.
// A node handed over without its measured size is hidden until it is measured
// again, and one handed over as a new object is drawn again. So sizes are kept,
// and a step that did not change keeps the very same object.

type Point={x:number;y:number};
type Size={width:number;height:number};
export type TileActions={
  onEdit:(id:string)=>void;
  onMenu:(id:string,at:Point)=>void;
  onRename:(id:string,label:string|null)=>void;
};
export type TileData={step:Step;active:boolean;hit:boolean;visual?:boolean;run?:NodeRun;pinned?:boolean;renaming?:boolean;
  /** Outputs with nothing after them, comma separated: each shows a + button. */
  open?:string;actions?:TileActions};
export type CanvasNode=Node<TileData>;
export type CanvasLook={
  selection:string[];visual:boolean;runs:Record<string,NodeRun>;pinned:string[];renaming?:string;open?:Record<string,string>;
  moved:Record<string,Point>;sizes:Record<string,Size>;
};

export function createCanvasNodes(actions:TileActions) {
  let cache=new Map<string,CanvasNode>();
  return (steps:Step[],look:CanvasLook):CanvasNode[]=>{
    const next=new Map<string,CanvasNode>();
    for(const step of steps) {
      const old=cache.get(step.id),{x,y}=look.moved[step.id]||step,measured=look.sizes[step.id];
      const active=look.selection.includes(step.id),run=look.runs[step.id];
      const pinned=look.pinned.includes(step.id),renaming=look.renaming===step.id,open=look.open?.[step.id]||'';
      const same=old&&old.data.step===step&&old.data.active===active&&old.data.run===run&&old.data.visual===look.visual
        &&old.data.pinned===pinned&&old.data.open===open&&old.data.renaming===renaming;
      const data=same?old.data:{step,active,hit:!!run,visual:look.visual,run,pinned,renaming,open,actions:look.visual?actions:undefined};
      next.set(step.id,old&&same&&old.position.x===x&&old.position.y===y&&old.measured===measured?old
        :{id:step.id,type:'step',selected:active,position:{x,y},measured,data});
    }
    cache=next;
    return [...next.values()];
  };
}

/** Sort React Flow's changes: sizes, moves still under the cursor, and everything the workflow itself keeps. */
export function splitChanges(changes:NodeChange[]) {
  const sizes:Record<string,Size>={},dragging:Record<string,Point>={},kept:NodeChange[]=[];
  for(const c of changes) {
    if(c.type==='dimensions') {if(c.dimensions) sizes[c.id]=c.dimensions;}
    else if(c.type==='position'&&c.dragging) {if(c.position) dragging[c.id]=c.position;}
    else kept.push(c);
  }
  return {sizes,dragging,kept,dropped:kept.some(c=>c.type==='position')};
}

/** `change` receives one final move when the steps are let go, so a drag is one undo step. */
export function useCanvasNodes(graph:Graph,look:Omit<CanvasLook,'moved'|'sizes'>,actions:TileActions,change:(changes:NodeChange[])=>void) {
  // The first set of actions is kept for good: each one only uses state setters.
  const [build]=useState(()=>createCanvasNodes(actions));
  const [moved,move]=useState<Record<string,Point>>({}),[sizes,measure]=useState<Record<string,Size>>({});
  const {selection,visual,runs,pinned,renaming,open}=look;
  const nodes=useMemo(()=>build(graph.nodes,{selection,visual,runs,pinned,renaming,open,moved,sizes}),
    [build,graph.nodes,selection,visual,runs,pinned,renaming,open,moved,sizes]);
  function onNodesChange(changes:NodeChange[]) {
    const found=splitChanges(changes);
    if(Object.keys(found.sizes).length) measure(old=>({...old,...found.sizes}));
    if(Object.keys(found.dragging).length) move(old=>({...old,...found.dragging}));
    if(found.dropped) move({});
    if(found.kept.length) change(found.kept);
  }
  return {nodes,onNodesChange};
}
