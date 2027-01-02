import { useEffect,useState,type RefObject } from 'react';
import { getViewportForBounds,type ReactFlowInstance } from '@xyflow/react';
import type { CanvasNode } from './useCanvasNodes';
import { PANEL,readPanel,resizeView,type PanelState } from './workflow-panel';

export type BottomPanel={state:PanelState;
  /** Follow a drag without saving it yet. */
  show:(next:PanelState)=>void;save:(next:PanelState)=>void;toggle:()=>void};

/** Size and state are kept in this browser. Read before the first paint, because the canvas
 *  fits the workflow to whatever room the panel leaves. */
export function useBottomPanel():BottomPanel {
  const [state,show]=useState<PanelState>(()=>{
    try {return readPanel(localStorage.getItem(PANEL.key));} catch {return PANEL.initial;}
  });
  function save(next:PanelState) {
    show(next);
    try {localStorage.setItem(PANEL.key,JSON.stringify(next));} catch { /* storage unavailable */ }
  }
  return {state,show,save,toggle:()=>save({...state,open:!state.open})};
}

export const ZOOM={min:.15,max:1.5};
/** Fitting never enlarges steps past their real size. */
export const FIT={padding:.15,maxZoom:1};
export type CanvasView=Pick<ReactFlowInstance<CanvasNode>,'getNodes'|'getNodesBounds'|'getViewport'|'setViewport'|'screenToFlowPosition'|'fitView'|'zoomIn'|'zoomOut'>;

/** Move the canvas to a step that was added out of sight; leave the view alone otherwise. */
export function reveal(view:CanvasView|null,el:HTMLElement|null,step:{x:number;y:number}) {
  if(!view||!el) return;
  const {x,y,zoom}=view.getViewport(),left=step.x*zoom+x,top=step.y*zoom+y;
  if(left>20&&top>50&&left+230*zoom<el.clientWidth-60&&top+150*zoom<el.clientHeight-60) return;
  void view.setViewport({x:el.clientWidth/2-(step.x+85)*zoom,y:el.clientHeight/2-(step.y+65)*zoom,zoom},{duration:200});
}

/** Keeps the steps in view whenever the canvas gains or loses room. Takes the element itself,
 *  not a ref: the builder opens in a portal, so the canvas appears after the first effects run. */
export function useSteadyView(el:HTMLElement|null,flow:RefObject<CanvasView|null>) {
  useEffect(()=>{
    if(!el) return;
    let before={width:el.clientWidth,height:el.clientHeight};
    const watch=new ResizeObserver(()=>{
      const after={width:el.clientWidth,height:el.clientHeight},view=flow.current,nodes=view?.getNodes()||[];
      if(!after.width||!after.height||(after.width===before.width&&after.height===before.height)) return;
      if(view&&nodes.length&&before.width&&before.height) {
        const steps=view.getNodesBounds(nodes);
        void view.setViewport(resizeView(view.getViewport(),before,after,steps,size=>getViewportForBounds(steps,size.width,size.height,ZOOM.min,FIT.maxZoom,FIT.padding)));
      }
      before=after;
    });
    watch.observe(el);
    return ()=>watch.disconnect();
  },[el,flow]);
}
