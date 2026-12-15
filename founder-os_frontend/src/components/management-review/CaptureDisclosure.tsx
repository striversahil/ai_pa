"use client";

// CaptureDisclosure — Management Review hides the original unstructured
// capture text behind the lead id (Lead Engine, 2026-12-15). The drawer
// description and raw aiPending item specs are no longer printed openly:
// a closed disclosure names the lead, the exact capture text sits inside.
export function CaptureLeadBlock({ leadNo, rawText, fallback }: {
  leadNo: string;
  rawText: string;
  /** Legacy rows without a capture lead: the stored description. */
  fallback?: string;
}) {
  const text = rawText || fallback || "";
  if (!leadNo && !text) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/30 px-3 py-2">
      {leadNo ? (
        <span className="font-mono text-[11px] font-bold text-[var(--color-brand-indigo)]">{leadNo}</span>
      ) : null}
      {text ? (
        <details className="min-w-0 flex-1">
          <summary className="cursor-pointer text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            Original capture — closed
          </summary>
          <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">{text}</p>
        </details>
      ) : null}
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
  if (!raw) return <p className={className}>{spec}</p>;
  return (
    <details className={className}>
      <summary className="cursor-pointer font-semibold text-[var(--text-secondary)]">
        {leadNo ? `${leadNo} · original capture` : "Original capture"} — closed
      </summary>
      <span className="mt-1 block whitespace-pre-wrap font-normal">{spec}</span>
    </details>
  );
}
