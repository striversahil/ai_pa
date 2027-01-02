"use client";
import type { ReactNode } from 'react';
import { BoxSelect,Copy,CopyPlus,ClipboardPaste,FlaskConical,LayoutGrid,Maximize2,PanelRightOpen,Pencil,Pin,Plus,Power,SquareDashed,StickyNote,Trash2 } from 'lucide-react';
import ContextMenu from '@/components/chat/ContextMenu';
import type { CanvasAction,MenuEntry,MenuTarget } from '@/integrations/workflow-menu';

const icons:Partial<Record<CanvasAction,typeof Copy>>={open:PanelRightOpen,test:FlaskConical,rename:Pencil,toggle:Power,pin:Pin,copy:Copy,
  paste:ClipboardPaste,duplicate:CopyPlus,delete:Trash2,layout:LayoutGrid,all:BoxSelect,clear:SquareDashed,add:Plus,insert:Plus,note:StickyNote,fit:Maximize2};

export function WorkflowCanvasMenu({target,entries,title,state,icon,act,close}:{
  target:MenuTarget;entries:MenuEntry[];title?:string;state?:string;icon?:ReactNode;act:(id:CanvasAction)=>void;close:()=>void;
}) {
  return <ContextMenu x={target.x} y={target.y} onClose={close}
    header={title&&<div className="flex items-center gap-2">{icon}<div className="min-w-0">
      <strong className="block truncate text-[13px]">{title}</strong>
      {state&&<span className="block truncate text-[11px] opacity-70" data-testid="workflow-menu-state">{state}</span>}
    </div></div>}
    items={entries.map(({id,...entry})=>{const Icon=icons[id];return {...entry,icon:Icon&&<Icon size={14}/>,onSelect:()=>act(id)};})}/>;
}
