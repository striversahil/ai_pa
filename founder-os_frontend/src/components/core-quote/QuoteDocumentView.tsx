"use client";

// The on-screen quotation is the same HTML/CSS renderer as Print / Save PDF.
// It fits the A4/Letter sheet to the drawer width, preserving exact page breaks.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { renderQuoteHtml } from "@/core-quote/render";
import { pageSize } from "@/core-quote/paginate";
import type { QuoteTemplate } from "@/core-quote/types";
import type { QuoteDocument } from "@/core-quote/document";

export default function QuoteDocumentView({ doc, template }: { doc: QuoteDocument; template: QuoteTemplate }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const rendered = useMemo(() => renderQuoteHtml(doc, template, { baseHref: typeof window !== "undefined" ? window.location.origin : "" }), [doc, template]);
  const size = pageSize(template.design);
  const pageW = size.w * 3.779527559;
  const pageH = size.h * 3.779527559;
  const gap = 34;
  const fullH = rendered.pageCount * pageH + Math.max(0, rendered.pageCount - 1) * gap;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setScale(Math.min(1, Math.max(0.25, (el.clientWidth - 2) / pageW)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageW]);

  return (
    <div ref={box} className="overflow-auto rounded-xl border border-[var(--border-card)] bg-[#e8edf3]">
      <div style={{ height: fullH * scale, width: pageW * scale }} className="mx-auto">
        <iframe
          title="Quotation document"
          srcDoc={rendered.html}
          sandbox="allow-same-origin"
          style={{ width: pageW, height: fullH, transform: `scale(${scale})`, transformOrigin: "top left", border: 0 }}
        />
      </div>
    </div>
  );
}