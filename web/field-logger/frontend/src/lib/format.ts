// format.ts — display-only formatting shared by the field screens.
// Dates arrive as YYYY-MM-DD from the worker; money arrives in rupees.
const DATE_FORMAT = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const MONEY_FORMAT = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

function parseDateOnly(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

export function formatDateLabel(date: string | null | undefined): string {
  if (!date) return "—";
  const value = parseDateOnly(date);
  return Number.isNaN(value.getTime()) ? date : DATE_FORMAT.format(value);
}

export function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(value);
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) return "—";
  const diff = Date.now() - value;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return formatDateTime(iso);
}

export function money(value: number | string | null | undefined): string {
  const amount = typeof value === "string" ? Number(value) : value;
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return MONEY_FORMAT.format(0);
  return MONEY_FORMAT.format(amount);
}

export function titleCase(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const STATUS_TONES: Record<string, string> = {
  draft: "warning",
  needs_review: "warning",
  pending: "warning",
  approved: "success",
  promoted: "success",
  rejected: "danger",
};

/** Visit + expense statuses share one pill language on the phone. */
export function statusMeta(status: string | null | undefined): { label: string; tone: string } {
  const key = String(status ?? "").trim().toLowerCase();
  return { label: titleCase(key || "Unknown"), tone: STATUS_TONES[key] ?? "muted" };
}
