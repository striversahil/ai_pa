import { cn } from "./ui";

const STATUS_STYLES: Record<string, string> = {
  APPROVED: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  PENDING: "bg-amber-50 text-amber-700 ring-amber-200/70",
  REJECTED: "bg-rose-50 text-rose-700 ring-rose-200/70",
  DRAFT: "bg-slate-100 text-slate-600 ring-slate-200/80",
  PAUSED: "bg-amber-50 text-amber-700 ring-amber-200/70",
  DISABLED: "bg-slate-100 text-slate-500 ring-slate-200",
  QUEUED: "bg-indigo-50 text-indigo-700 ring-indigo-200/70",
  RUNNING: "bg-sky-50 text-sky-700 ring-sky-200/70",
  COMPLETED: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  FAILED: "bg-rose-50 text-rose-700 ring-rose-200/70",
  CANCELLED: "bg-slate-100 text-slate-500 ring-slate-200",
  SENT: "bg-sky-50 text-sky-700 ring-sky-200/70",
  DELIVERED: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  READ: "bg-violet-50 text-violet-700 ring-violet-200/70",
  SKIPPED: "bg-slate-100 text-slate-500 ring-slate-200",
  INVALID: "bg-rose-50 text-rose-700 ring-rose-200/70",
  SUPPRESSED: "bg-amber-50 text-amber-700 ring-amber-200/70",
  VALID: "bg-emerald-50 text-emerald-700 ring-emerald-200/70",
  BOUNCED: "bg-rose-50 text-rose-700 ring-rose-200/70",
  COMPLAINED: "bg-rose-50 text-rose-700 ring-rose-200/70",
  UNSUBSCRIBED: "bg-slate-100 text-slate-600 ring-slate-200/80",
  SENDING: "bg-sky-50 text-sky-700 ring-sky-200/70",
};

const STATUS_LABELS: Record<string, string> = {
  APPROVED: "Approved",
  PENDING: "In review",
  REJECTED: "Rejected",
  DRAFT: "Draft",
  PAUSED: "Paused",
  DISABLED: "Disabled",
  QUEUED: "Queued",
  RUNNING: "Sending",
  COMPLETED: "Completed",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
  SENT: "Sent",
  DELIVERED: "Delivered",
  READ: "Read",
  SKIPPED: "Skipped",
  INVALID: "Invalid",
  SUPPRESSED: "Suppressed",
  VALID: "Valid",
  BOUNCED: "Bounced",
  COMPLAINED: "Complained",
  UNSUBSCRIBED: "Unsubscribed",
  SENDING: "Sending",
};

export function StatusBadge({ status, dot = true }: { status: string; dot?: boolean }) {
  const value = String(status || "DRAFT").toUpperCase();
  const style = STATUS_STYLES[value] || "bg-slate-100 text-slate-600 ring-slate-200";
  const active = value === "RUNNING" || value === "PENDING";
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset", style)}>
      {dot ? <span className={cn("h-1.5 w-1.5 rounded-full bg-current", active && "animate-pulse")} /> : null}
      {STATUS_LABELS[value] || value}
    </span>
  );
}

export function CategoryBadge({ category }: { category: string }) {
  const marketing = category === "MARKETING";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] ring-1 ring-inset",
        marketing
          ? "bg-violet-50 text-violet-600 ring-violet-200/70"
          : "bg-sky-50 text-sky-600 ring-sky-200/70"
      )}
    >
      {marketing ? "Marketing" : "Utility"}
    </span>
  );
}
