"use client";
import type { ReactNode, RefObject } from 'react';
import { FlaskConical, Loader2, Maximize2, PanelBottom, Plus, Search, StickyNote, WandSparkles, ZoomIn, ZoomOut } from 'lucide-react';
import { FIT, type CanvasView } from '@/integrations/useBottomPanel';
import type { CanvasAction } from '@/integrations/workflow-menu';

function Tool({ label, disabled, pressed, onClick, children }: { label: string; disabled?: boolean; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}
    className={`pointer-events-auto flex size-9 items-center justify-center rounded-lg border border-[var(--border-card)] bg-[var(--bg-card)] shadow-sm transition hover:text-indigo-500 disabled:opacity-40 ${pressed ? 'text-indigo-500' : ''}`}>{children}</button>;
}

/** Buttons around the edge of the canvas: add and find on the right, view controls below, the test button in the middle. */
export function WorkflowCanvasTools({ flow, canEdit, busy, testing, panelOpen, act, onTest }: {
  flow: RefObject<CanvasView | null>; canEdit: boolean; busy: boolean; testing: boolean; panelOpen: boolean; act: (action: CanvasAction) => void; onTest: () => void;
}) {
  return <>
    <div className="pointer-events-none absolute right-3 top-3 z-[5] flex flex-col gap-2">
      <Tool label="Add step" disabled={!canEdit || busy} onClick={() => act('add')}><Plus size={17} /></Tool>
      <Tool label="Find step (Ctrl F)" onClick={() => act('find')}><Search size={15} /></Tool>
      <Tool label="Add sticky note (Shift S)" disabled={!canEdit || busy} onClick={() => act('note')}><StickyNote size={15} /></Tool>
      <Tool label="Show test panel (L)" pressed={panelOpen} onClick={() => act('panel')}><PanelBottom size={15} /></Tool>
    </div>
    <div className="pointer-events-none absolute bottom-3 left-3 z-[5] flex gap-2">
      <Tool label="Fit to screen" onClick={() => void flow.current?.fitView(FIT)}><Maximize2 size={15} /></Tool>
      <Tool label="Zoom in" onClick={() => void flow.current?.zoomIn()}><ZoomIn size={15} /></Tool>
      <Tool label="Zoom out" onClick={() => void flow.current?.zoomOut()}><ZoomOut size={15} /></Tool>
      <Tool label="Tidy up (Shift Alt T)" disabled={!canEdit || busy} onClick={() => act('layout')}><WandSparkles size={15} /></Tool>
    </div>
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-[5] flex justify-center">
      <button type="button" disabled={busy} onClick={onTest}
        className="pointer-events-auto inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-semibold text-white shadow-md transition hover:bg-indigo-700 disabled:opacity-60">
        {testing ? <Loader2 size={16} className="animate-spin" /> : <FlaskConical size={16} />}{testing ? 'Testing workflow…' : 'Test workflow'}
      </button>
    </div>
  </>;
}
