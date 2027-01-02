"use client";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react';

export type CanvasEdgeData = { canEdit?: boolean; onInsert?: (edgeId: string) => void };

export function WorkflowCanvasEdge({
  id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, markerEnd, label, animated, selected, data,
}: EdgeProps) {
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const actions = data as CanvasEdgeData | undefined;
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={{
      ...style,
      ...(animated ? { strokeDasharray: '5 5' } : {}),
      filter: selected ? 'drop-shadow(0 0 2px var(--color-accent))' : undefined,
    }} />
    <EdgeLabelRenderer>
      <div style={{ position: 'absolute', transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, pointerEvents: 'all' }}
        className="nodrag nopan flex items-center gap-1">
        {label ? <span className="rounded-md border border-[var(--border-card)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-medium shadow-sm">{label}</span> : null}
        {actions?.canEdit && <button type="button" title="Insert a step on this connection" aria-label="Insert step on connection"
          className="flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-card)] bg-[var(--bg-card)] text-sm font-bold leading-none text-indigo-500 shadow-sm transition hover:border-indigo-500 hover:bg-indigo-500 hover:text-white"
          onClick={(event) => { event.stopPropagation(); actions.onInsert?.(id); }}>+</button>}
      </div>
    </EdgeLabelRenderer>
  </>;
}
