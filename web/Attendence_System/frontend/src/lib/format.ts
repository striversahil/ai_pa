import type { AttendanceStatus } from "./types";

const DATE_FORMAT = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const LONG_DATE_FORMAT = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function parseDateOnly(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

export function formatDateLabel(date: string): string {
  return DATE_FORMAT.format(parseDateOnly(date));
}

export function formatLongDate(date: string): string {
  return LONG_DATE_FORMAT.format(parseDateOnly(date));
}

export function todayIst(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values: Record<string, string> = {};
  for (const part of parts) if (part.type !== "literal") values[part.type] = part.value;
  return `${values.year}-${values.month}-${values.day}`;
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

export function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const [hourRaw, minute] = value.split(":").map(Number);
  if (!Number.isFinite(hourRaw) || !Number.isFinite(minute)) return value;
  const suffix = hourRaw >= 12 ? "PM" : "AM";
  const hour = hourRaw % 12 || 12;
  return `${hour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

export function formatDuration(minutes: number): string {
  if (!minutes || minutes <= 0) return "—";
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return hours ? `${hours}h ${rest.toString().padStart(2, "0")}m` : `${rest}m`;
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

export const STATUS_META: Record<AttendanceStatus, { label: string; tone: string }> = {
  present: { label: "Present", tone: "success" },
  late: { label: "Late", tone: "warning" },
  absent: { label: "Absent", tone: "danger" },
  half_day: { label: "Half day", tone: "info" },
  leave: { label: "Leave", tone: "muted" },
};

export function statusMeta(status: string | null | undefined) {
  return STATUS_META[(status as AttendanceStatus) || "present"] || { label: status || "—", tone: "muted" };
}

export function accuracyLabel(meters: number | null | undefined): string {
  if (meters === null || meters === undefined) return "—";
  return `±${Math.round(meters)} m`;
}

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
