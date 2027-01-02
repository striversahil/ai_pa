// The bottom panel's size rules, and what the canvas does when its own size changes.

export type PanelState={open:boolean;
  /** Share of the space it splits with the canvas, so it suits any window. */
  ratio:number};
export const PANEL={key:'workflow-bottom-panel',min:140,canvas:140,collapseBelow:90,initial:{open:false,ratio:.38} as PanelState};

/** What was saved on the last visit, or the starting size if that is missing or damaged. */
export function readPanel(saved:string|null):PanelState {
  try {
    const value=JSON.parse(saved||'null');
    if(typeof value?.open==='boolean'&&typeof value.ratio==='number'&&value.ratio>0&&value.ratio<1) return {open:value.open,ratio:value.ratio};
  } catch { /* damaged entry */ }
  return PANEL.initial;
}

/** `height` is where the edge is held, in a space `room` tall. Held very low, the panel folds
 *  away and keeps the size it had when the drag began, ready for next time. */
export function dragPanel(start:PanelState,height:number,room:number):PanelState {
  if(room<=0) return start;
  if(height<PANEL.collapseBelow) return {open:false,ratio:start.ratio};
  const most=Math.max(PANEL.min,room-PANEL.canvas);
  return {open:true,ratio:Math.min(.95,Math.min(most,Math.max(PANEL.min,height))/room)};
}

type Size={width:number;height:number};
type Box=Size&{x:number;y:number};
export type View={x:number;y:number;zoom:number};

const near=(a:View,b:View)=>Math.abs(a.x-b.x)<2&&Math.abs(a.y-b.y)<2&&Math.abs(a.zoom-b.zoom)<.01;
const shows=(view:View,box:Box,size:Size)=>{
  const left=box.x*view.zoom+view.x,top=box.y*view.zoom+view.y;
  return left>=-1&&top>=-1&&left+box.width*view.zoom<=size.width+1&&top+box.height*view.zoom<=size.height+1;
};

/** The view to use after the canvas changes size. A fitted workflow is fitted again; a view the
 *  person chose keeps its zoom and centre, unless that would hide steps that were all visible. */
export function resizeView(view:View,before:Size,after:Size,steps:Box,fit:(size:Size)=>View):View {
  if(near(view,fit(before))) return fit(after);
  const moved={...view,x:view.x+(after.width-before.width)/2,y:view.y+(after.height-before.height)/2};
  return shows(view,steps,before)&&!shows(moved,steps,after)?fit(after):moved;
}
