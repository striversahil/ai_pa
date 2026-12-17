"use client";

// CaptureDisclosure — Management Review hides the original unstructured
// capture text behind the lead id (Lead Engine, 2026-12-15). The drawer
// description and raw aiPending item specs are no longer printed openly:
// a collapsed row names the lead, the exact capture text opens inside.
// Restyled 2026-12-17 (founder: the bare "Original capture — closed" line
// read like a stray label): a real toggle row + a quoted text block.
import { useState } from "react";

const Chevron = ({ open }: { open: boolean }) => (
  <svg className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
  </svg>
);

const DocIcon = () => (
  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M7 3h7l5 5v13a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zM14 3v5h5M9 13h6M9 17h4" />
  </svg>
);

export function CaptureLeadBlock({ leadNo, rawText, fallback }: {
  leadNo: string;
  rawText: string;
  /** Legacy rows without a capture lead: the stored description. */
  fallback?: string;
}) {
  const [open, setOpen] = useState(false);
  const text = rawText || fallback || "";
  if (!leadNo && !text) return null;
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)]">
      <button type="button" disabled={!text} onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="flex w-full items-center gap-2.5 border-0 bg-transparent px-3 py-2 text-left enabled:cursor-pointer enabled:hover:bg-[var(--bg-input)]/50">
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"><DocIcon /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-bold text-[var(--text-primary)]">Original enquiry text</span>
          <span className="block text-[10px] text-[var(--text-tertiary)]">As captured from the client, before items were split</span>
        </span>
        {leadNo && (
          <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-400">{leadNo}</span>
        )}
        {text && (
          <span className="flex items-center gap-1 text-[11px] font-bold text-[var(--text-secondary)]">
            {open ? "Hide" : "Show"} <Chevron open={open} />
          </span>
        )}
      </button>
      {open && text && (
        <div className="border-t border-[var(--border-card)] px-3 py-2.5">
          <p className="whitespace-pre-wrap border-l-2 border-indigo-500/40 pl-3 text-xs leading-relaxed text-[var(--text-secondary)]">{text}</p>
        </div>
      )}
    </div>
  );
}

/** One item spec line: raw aiPending text collapses behind the lead id,
 *  decided specs print as before. */
export function SpecPara({ spec, raw, leadNo, className }: {
  spec: string;
  raw: boolean;
  leadNo?: string;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  if (!raw) return <p className={className}>{spec}</p>;
  return (
    <div className={className}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-card)] bg-[var(--bg-input)]/40 px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        {leadNo && <span className="font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-400">{leadNo}</span>}
        {open ? "Hide" : "Show"} original text <Chevron open={open} />
      </button>
      {open && (
        <span className="mt-1.5 block whitespace-pre-wrap border-l-2 border-indigo-500/40 pl-3 font-normal">{spec}</span>
      )}
    </div>
  );
}
