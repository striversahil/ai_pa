const IST = "Asia/Kolkata";

const IST_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: IST,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export interface IstParts {
  date: string;
  time: string;
  seconds: number;
  minutes: number;
}

export function istParts(date = new Date()): IstParts {
  const parts: Record<string, string> = {};
  for (const part of IST_FORMATTER.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${hour}:${parts.minute}`,
    seconds: Number(parts.second),
    minutes: Number(hour) * 60 + Number(parts.minute),
  };
}

export function todayIst(date = new Date()): string {
  return istParts(date).date;
}

export function timeIst(date = new Date()): string {
  return istParts(date).time;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function addDays(dateStr: string, delta: number): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + delta));
  return value.toISOString().slice(0, 10);
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value;
}

export function isValidTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function toMinutes(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function isOvernightShift(start: string, end: string): boolean {
  return toMinutes(end) <= toMinutes(start);
}

export function attendanceDateFor(now: Date, start: string, end: string): string {
  const parts = istParts(now);
  if (isOvernightShift(start, end) && parts.minutes < toMinutes(end)) {
    return addDays(parts.date, -1);
  }
  return parts.date;
}

export function minutesBetween(start: string, end: string): number {
  let diff = toMinutes(end) - toMinutes(start);
  if (diff < 0) diff += 24 * 60;
  return diff;
}

export function lateMinutes(inTime: string | null, shiftStart: string, grace = 10): number {
  if (!inTime) return 0;
  return Math.max(0, toMinutes(inTime) - toMinutes(shiftStart) - grace);
}

export function isFreshTime(iso: unknown, maxAgeMs = 5 * 60 * 1000): boolean {
  if (typeof iso !== "string") return false;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return false;
  return Math.abs(Date.now() - parsed) <= maxAgeMs;
}
