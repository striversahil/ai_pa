import type { Step } from './workflows';
import type { NodeRun } from './workflow-run';

// What a right-click offers, by what was clicked and the state it is in.
// Entries that cannot be used now stay in place, greyed out.
export type CanvasAction='open'|'test'|'rename'|'toggle'|'pin'|'copy'|'paste'|'cut'|'duplicate'|'delete'|'layout'|'all'|'clear'
  |'undo'|'redo'|'save'|'find'|'add'|'note'|'fit'|'insert'|'panel';
export type MenuEntry={id:CanvasAction;label:string;hint?:string;disabled?:boolean;divider?:boolean;danger?:boolean};
export type MenuTarget={kind:'node'|'pane'|'edge';x:number;y:number};

export type NodeMenuState={canEdit:boolean;busy:boolean;pinned:string[];
  /** Pinned output belongs to the test data, so it has no effect on a real CRM record. */
  onRecord:boolean};

/** Steps the selection can change: Start can never be switched off, copied or removed. */
export const editable=(steps:Step[])=>steps.filter(n=>n.kind!=='trigger');
/** One press switches the whole selection the same way: off while any step is on. */
export const turnsOff=(steps:Step[])=>editable(steps).some(n=>!n.disabled);

export function nodeMenu(steps:Step[],{canEdit,busy,pinned,onRecord}:NodeMenuState):MenuEntry[] {
  const one=steps.length===1?steps[0]:undefined,free=editable(steps);
  const locked=!canEdit||busy,fixed=locked||!free.length;
  const many=steps.length>1?` ${free.length} steps`:'';
  const note=one?.kind==='note';
  const single:MenuEntry[]=one?[
    {id:'open',label:'Open…',hint:'Enter'},
    {id:'test',label:'Test step',disabled:busy||note},
    {id:'rename',label:'Rename',hint:'F2',disabled:locked},
  ]:[];
  return [...single,
    {id:'toggle',label:`${turnsOff(steps)||!free.length?'Deactivate':'Activate'}${many}`,hint:'D',disabled:fixed||note,divider:!!one},
    ...(one?[{id:'pin' as const,label:pinned.includes(one.id)?'Unpin output':'Pin output',hint:'P',disabled:locked||note||onRecord}]:[]),
    {id:'copy',label:`Copy${many}`,hint:'Ctrl C',disabled:fixed,divider:true},
    {id:'duplicate',label:`Duplicate${many}`,hint:'Ctrl D',disabled:fixed},
    {id:'layout',label:'Tidy up workflow',hint:'Shift Alt T',disabled:locked,divider:true},
    {id:'all',label:'Select all',hint:'Ctrl A'},
    {id:'clear',label:'Clear selection',hint:'Esc'},
    {id:'delete',label:`Delete${many}`,hint:'Del',disabled:fixed,divider:true,danger:true}];
}

export function paneMenu({canEdit,busy,canPaste,canNote,selected}:{canEdit:boolean;busy:boolean;canPaste:boolean;canNote:boolean;selected:boolean}):MenuEntry[] {
  const locked=!canEdit||busy;
  return [
    {id:'add',label:'Add step…',disabled:locked},
    {id:'note',label:'Add note',hint:'Shift S',disabled:locked||!canNote},
    {id:'paste',label:'Paste',hint:'Ctrl V',disabled:locked||!canPaste},
    {id:'layout',label:'Tidy up workflow',hint:'Shift Alt T',disabled:locked,divider:true},
    {id:'fit',label:'Fit to screen'},
    {id:'all',label:'Select all',hint:'Ctrl A',divider:true},
    {id:'clear',label:'Clear selection',hint:'Esc',disabled:!selected}];
}

export const edgeMenu=({canEdit,busy}:{canEdit:boolean;busy:boolean}):MenuEntry[]=>[
  {id:'insert',label:'Insert step…',disabled:!canEdit||busy},
  {id:'delete',label:'Remove connection',hint:'Del',disabled:!canEdit||busy,divider:true,danger:true}];

/** The step's state in words, for the top of its menu. */
export function stepState(step:Step,run:NodeRun|undefined,pinned:boolean):string {
  const last=run&&{running:'Running now',success:'Last test passed',failed:'Last test failed',waiting:'Waiting in test',skipped:'Skipped in test'}[run.status];
  return [step.kind==='trigger'||step.kind==='note'?'':step.disabled?'Deactivated':'Active',pinned?'Output pinned':'',last||'']
    .filter(Boolean).join(' · ');
}
