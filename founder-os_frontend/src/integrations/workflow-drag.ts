// Dragging a field from an earlier step into a setting. This file only decides
// what is being dragged and where it may land; WorkflowFieldDrag.tsx feeds it
// pointer events and draws the chip.
export type DragField={path:string;label:string;value?:string};
/** `over` runs on every move, `leave` exactly once per visit, also after a drop. */
export type DropTarget={over:(x:number,y:number)=>void;leave:()=>void;drop:(field:DragField,x:number,y:number)=>void};
export type DragState={field:DragField|null;over:boolean;dropped:boolean};

const LIFT_PX=5,EDGE_PX=40,MAX_SCROLL_PX=14;
const idle:DragState={field:null,over:false,dropped:false};

/** Pixels to scroll this frame when the pointer is near a pane's top or bottom edge. */
export function edgeScroll(y:number,top:number,bottom:number):number {
  const edge=Math.min(EDGE_PX,(bottom-top)/4);
  if(y<top||y>bottom||edge<=0) return 0;
  const near=y<top+edge?y-top-edge:y>bottom-edge?y-bottom+edge:0;
  return near?Math.sign(near)*Math.ceil(Math.abs(near)/edge*MAX_SCROLL_PX):0;
}

export function createFieldDrag(hit:(x:number,y:number)=>DropTarget|undefined) {
  let pressed:{field:DragField;x:number;y:number}|null=null,state=idle,target:DropTarget|undefined;
  const listeners=new Set<()=>void>();
  const set=(next:DragState)=>{state=next;listeners.forEach(run=>run());};
  function aim(next?:DropTarget) {
    if(next===target) return;
    target?.leave();target=next;
    set({...state,over:!!next});
  }
  function finish(dropped:boolean) {
    const lifted=!!state.field;
    pressed=null;target?.leave();target=undefined;
    if(lifted) set({...idle,dropped});
  }
  /** True once the field has lifted; small movements stay an ordinary click. */
  function move(x:number,y:number):boolean {
    if(!pressed) return false;
    if(!state.field) {
      if(Math.hypot(x-pressed.x,y-pressed.y)<LIFT_PX) return false;
      set({field:pressed.field,over:false,dropped:false});
    }
    aim(hit(x,y));target?.over(x,y);
    return true;
  }
  return {
    move,
    press(field:DragField,x:number,y:number) {finish(false);pressed={field,x,y};},
    release(x:number,y:number):boolean {
      const field=move(x,y)?state.field:null,landed=field?target:undefined;
      try {if(field) landed?.drop(field,x,y);}
      finally {finish(!!landed);}
      return !!landed;
    },
    cancel:()=>finish(false),
    snapshot:()=>state,
    subscribe(run:()=>void) {listeners.add(run);return ()=>{listeners.delete(run);};},
  };
}
