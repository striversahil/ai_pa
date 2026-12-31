export const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");

export function Fact({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</dt>
      <dd className={`truncate text-xs text-[var(--text-primary)] ${mono ? "font-mono" : ""}`} title={value}>{value || "—"}</dd>
    </div>
  );
}
