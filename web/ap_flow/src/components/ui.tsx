import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? (
          <p className="mb-2 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#6b7f1a]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand)] ring-4 ring-[var(--brand-soft)]" />
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-[var(--ink)] sm:text-[34px]">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-[var(--muted)]">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "emerald",
  spark,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: LucideIcon;
  tone?: "emerald" | "blue" | "amber" | "violet";
  spark?: number[];
}) {
  const tones = {
    emerald: "bg-emerald-50 text-emerald-600",
    blue: "bg-sky-50 text-sky-600",
    amber: "bg-amber-50 text-amber-600",
    violet: "bg-violet-50 text-violet-600",
  };
  return (
    <div className="app-card group p-5 transition-transform duration-200 hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{label}</p>
          <p className="mt-2.5 text-[29px] font-semibold tracking-[-0.055em] text-[var(--ink)]">{value}</p>
        </div>
        <div className={cn("grid h-9 w-9 place-items-center rounded-[11px]", tones[tone])}>
          <Icon size={16} strokeWidth={2.1} />
        </div>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        {hint ? <div className="text-[11px] leading-snug text-[var(--muted)]">{hint}</div> : <div />}
        {spark ? (
          <div className="stat-spark opacity-80 transition group-hover:opacity-100">
            {spark.map((height, index) => (
              <span key={index} style={{ height: Math.max(5, Math.min(30, height)) }} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="app-card flex flex-col items-center px-6 py-16 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--brand-soft)] text-[#596b13]">
        <Icon size={22} strokeWidth={1.8} />
      </div>
      <h3 className="mt-4 text-[15px] font-semibold text-[var(--ink)]">{title}</h3>
      <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-[var(--muted)]">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ProgressBar({
  value,
  tone = "emerald",
  className,
}: {
  value: number;
  tone?: "emerald" | "blue" | "amber" | "rose";
  className?: string;
}) {
  const tones = {
    emerald: "bg-emerald-500",
    blue: "bg-sky-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
  };
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-slate-100", className)}>
      <div
        className={cn("h-full rounded-full transition-all duration-500", tones[tone])}
        style={{ width: Math.max(0, Math.min(100, value)) + "%" }}
      />
    </div>
  );
}

export function SectionTitle({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-5 py-4">
      <div>
        <h2 className="text-[14px] font-semibold tracking-[-0.02em] text-[var(--ink)]">{title}</h2>
        {description ? <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
