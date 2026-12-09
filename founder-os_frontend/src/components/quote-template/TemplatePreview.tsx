"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { buildQuoteDocument } from "@/core-quote/document";
import { renderQuoteHtml } from "@/core-quote/render";
import { SAMPLE_ITEMS, sampleQuote } from "@/core-quote/sample";
import { pageSize } from "@/core-quote/paginate";
import type { QuoteTemplate } from "@/core-quote/types";
import { normalizeColumns } from "@/core-quote/template";
import { inchToMm } from "@/core-quote/paginate";
import ColumnDragBar, { PREVIEW_TABLE_HEADER_PX } from "./ColumnDragBar";

export interface TemplatePreviewProps {
  template: QuoteTemplate;
  nonce: number;
  /** Writes dragged column widths back into the builder's staged template. */
  onColumnWidths?: (widths: number[]) => void;
}

export default function TemplatePreview({ template, nonce, onColumnWidths }: TemplatePreviewProps) {
  const [page, setPage] = useState(0);
  const [scale, setScale] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const doc = useMemo(() => buildQuoteDocument(sampleQuote(), SAMPLE_ITEMS, template), [template]);
  const rendered = useMemo(() => renderQuoteHtml(doc, template, { page, baseHref: typeof window !== "undefined" ? window.location.origin : "" }), [doc, template, page]);
  const size = pageSize(template.design);
  const [resizeOn, setResizeOn] = useState(true);
  const widthPx = size.w * 3.779527559;
  const heightPx = size.h * 3.779527559;
  // The items table is as wide as the page body; the drag overlay sits over its
  // header row, which the paginator reserves there on the first page only.
  const visibleCols = useMemo(() => normalizeColumns(template.design.table.columns).filter((c) => c.visible), [template.design.table.columns]);
  const tableWidthPx = (size.w - inchToMm(template.design.paper.marginLeft) - inchToMm(template.design.paper.marginRight)) * 3.779527559;
  const tableTopPx = rendered.tableTopMm * 3.779527559;
  const canDrag = !!onColumnWidths && page === 0 && visibleCols.length > 1;

  useEffect(() => { setPage((p) => Math.min(p, Math.max(0, rendered.pageCount - 1))); }, [rendered.pageCount]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const avail = Math.max(260, el.clientWidth - 36);
      setScale(Math.min(1, avail / widthPx));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [widthPx]);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-[var(--surface-soft)]">
      <div className="flex flex-shrink-0 items-center gap-2 border-b border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2">
        <FileText size={14} className="text-[var(--text-tertiary)]" />
        <span className="text-[11px] font-bold text-[var(--text-primary)]">Live preview</span>
        <span className="rounded-md bg-[var(--bg-input)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-tertiary)]">{template.design.paper.size} · {template.design.paper.orientation}</span>
        <span className="flex-1" />
        {onColumnWidths ? (
          <button type="button" onClick={() => setResizeOn((v) => !v)} className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${resizeOn ? "border-[var(--color-brand-indigo)] text-[var(--color-brand-indigo)]" : "border-[var(--border-card)] text-[var(--text-tertiary)]"}`} title="Drag the column dividers to resize the items table">
            Column widths
          </button>
        ) : null}
        <button type="button" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page <= 0} className="rounded-md border border-[var(--border-card)] p-1 text-[var(--text-secondary)] disabled:opacity-40" aria-label="Previous page"><ChevronLeft size={14} /></button>
        <span className="min-w-[74px] text-center text-[10px] font-semibold text-[var(--text-secondary)]">Page {page + 1} of {rendered.pageCount}</span>
        <button type="button" onClick={() => setPage((p) => Math.min(rendered.pageCount - 1, p + 1))} disabled={page >= rendered.pageCount - 1} className="rounded-md border border-[var(--border-card)] p-1 text-[var(--text-secondary)] disabled:opacity-40" aria-label="Next page"><ChevronRight size={14} /></button>
      </div>
      <div ref={box} className="min-h-[320px] flex-1 overflow-auto overscroll-contain p-4 lg:min-h-0">
        <div style={{ height: heightPx * scale + (canDrag ? PREVIEW_TABLE_HEADER_PX * scale : 0), width: widthPx * scale }} className="relative mx-auto">
          <iframe
            key={`${nonce}-${page}-${resizeOn ? 1 : 0}`}
            title="Quotation template preview"
            srcDoc={rendered.html}
            sandbox="allow-same-origin"
            style={{ width: widthPx, height: heightPx, transform: `scale(${scale})`, transformOrigin: "top left", border: 0 }}
          />
          {canDrag && resizeOn ? (
            <div className="absolute" style={{ left: 0, top: tableTopPx * scale, width: tableWidthPx * scale }}>
              <ColumnDragBar widths={visibleCols.map((c) => c.width)} tableWidthPx={tableWidthPx} scale={scale} onChange={onColumnWidths} />
            </div>
          ) : null}
        </div>
      </div>
      <div className="flex flex-shrink-0 items-center justify-between border-t border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-1.5 text-[10px] text-[var(--text-tertiary)]">
        <span>Sample: Shreeji Agro Foods · 6 lines</span>
        <span>{size.w} × {size.h} mm</span>
      </div>
    </div>
  );
}