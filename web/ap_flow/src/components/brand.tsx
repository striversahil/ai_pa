import { cn } from "./ui";

export function Brand({
  light = false,
  compact = false,
  className,
}: {
  light?: boolean;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="relative grid h-9 w-9 place-items-center overflow-hidden rounded-[12px] bg-[var(--brand)] shadow-[0_8px_20px_-12px_rgba(180,235,70,0.9)]">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M5 6.2h9.2a3.8 3.8 0 0 1 3.8 3.8v1.4a3.8 3.8 0 0 1-3.8 3.8H9.3L5.6 18v-3.1A3.8 3.8 0 0 1 5 12.8V6.2Z"
            fill="#141412"
          />
          <path d="M15.6 9.1h1.9a2.5 2.5 0 0 1 0 5h-2.1" stroke="#D9FF57" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      </div>
      {!compact ? (
        <div className="leading-none">
          <p className={cn("text-[17px] font-semibold tracking-[-0.045em]", light ? "text-white" : "text-[var(--ink)]")}>
            ap<span className="text-[var(--brand)]">_</span>flow
          </p>
          <p className={cn("mt-1.5 text-[8.5px] font-semibold uppercase tracking-[0.19em]", light ? "text-slate-500" : "text-[var(--muted)]")}>
            Marketing operations
          </p>
        </div>
      ) : null}
    </div>
  );
}
