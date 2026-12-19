import { ScheduleError, type RecurrenceRule } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidTimezone(timezone: string): boolean {
  if (!timezone || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)*$/.test(timezone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function assertTimezone(timezone: string | null | undefined): string {
  const clean = String(timezone || "UTC").trim() || "UTC";
  if (!isValidTimezone(clean)) {
    throw new ScheduleError("Invalid IANA timezone: " + clean, 400, "INVALID_TIMEZONE");
  }
  return clean;
}

export function parseDateValue(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value.trim());
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseTimeOfDay(value: unknown): { hour: number; minute: number; text: string } {
  const text = typeof value === "string" && value.trim() ? value.trim() : "09:00";
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) throw new ScheduleError("Recurrence time must be HH:mm.", 400, "INVALID_RECURRENCE");
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new ScheduleError("Recurrence time must be between 00:00 and 23:59.", 400, "INVALID_RECURRENCE");
  }
  return { hour, minute, text: String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0") };
}

export function normalizeRecurrence(input: unknown): RecurrenceRule {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ScheduleError("Provide a recurrence object.", 400, "INVALID_RECURRENCE");
  }
  const value = input as Record<string, unknown>;
  const frequency = String(value.frequency || "").trim().toLowerCase();
  if (!["daily", "weekly", "monthly"].includes(frequency)) {
    throw new ScheduleError("Recurrence frequency must be daily, weekly or monthly.", 400, "INVALID_RECURRENCE");
  }
  const rawInterval = Number(value.interval ?? 1);
  if (!Number.isInteger(rawInterval) || rawInterval < 1 || rawInterval > 365) {
    throw new ScheduleError("Recurrence interval must be an integer between 1 and 365.", 400, "INVALID_RECURRENCE");
  }
  const time = parseTimeOfDay(value.time);
  const rule: RecurrenceRule = {
    frequency: frequency as RecurrenceRule["frequency"],
    interval: rawInterval,
    time: time.text,
  };
  if (rule.frequency === "weekly") {
    const rawDays = Array.isArray(value.weekdays)
      ? value.weekdays
      : typeof value.weekdays === "string"
        ? value.weekdays.split(",")
        : [];
    const days = [...new Set(rawDays.map((item) => Number(item)))]
      .filter((item) => Number.isInteger(item) && item >= 0 && item <= 6)
      .sort((a, b) => a - b);
    if (days.length === 0) {
      throw new ScheduleError("Weekly recurrence needs weekdays (0=Sunday…6=Saturday).", 400, "INVALID_RECURRENCE");
    }
    rule.weekdays = days;
  }
  if (rule.frequency === "monthly") {
    const day = Number(value.dayOfMonth ?? 1);
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      throw new ScheduleError("Monthly recurrence dayOfMonth must be between 1 and 31.", 400, "INVALID_RECURRENCE");
    }
    rule.dayOfMonth = day;
  }
  return rule;
}

export function getZonedParts(date: Date, timezone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year || 1970,
    month: parts.month || 1,
    day: parts.day || 1,
    hour: parts.hour === 24 ? 0 : parts.hour || 0,
    minute: parts.minute || 0,
    second: parts.second || 0,
  };
}

export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string
): Date {
  const target = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let result = target;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = getZonedParts(new Date(result), timezone);
    const asIfUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0);
    const offset = asIfUtc - result;
    const adjusted = target - offset;
    if (Math.abs(adjusted - result) < 1000) return new Date(adjusted);
    result = adjusted;
  }
  return new Date(result);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function localDateAsUtcNumber(parts: { year: number; month: number; day: number }): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}

/** Next occurrence strictly after the supplied instant. */
export function nextOccurrence(rule: RecurrenceRule, timezone: string, after: Date): Date {
  const tz = assertTimezone(timezone);
  const local = getZonedParts(after, tz);
  const { hour, minute } = parseTimeOfDay(rule.time);
  const afterMs = after.getTime();
  const candidateForDate = (dayNumber: number): Date => {
    const date = new Date(dayNumber * DAY_MS);
    return zonedTimeToUtc(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      hour,
      minute,
      tz
    );
  };
  const startDayNumber = localDateAsUtcNumber(local);

  if (rule.frequency === "daily") {
    for (let step = 0; step <= 400; step += 1) {
      const candidate = candidateForDate(startDayNumber + step * rule.interval);
      if (candidate.getTime() > afterMs) return candidate;
    }
  } else if (rule.frequency === "weekly") {
    const weekdays = rule.weekdays && rule.weekdays.length > 0 ? rule.weekdays : [1];
    const startWeek = Math.floor((startDayNumber - new Date(startDayNumber * DAY_MS).getUTCDay()) / 7);
    const maxDays = 7 * Math.max(1, rule.interval) + 14;
    for (let offset = 0; offset <= maxDays; offset += 1) {
      const dayNumber = startDayNumber + offset;
      const weekday = new Date(dayNumber * DAY_MS).getUTCDay();
      if (!weekdays.includes(weekday)) continue;
      const week = Math.floor((dayNumber - weekday) / 7);
      if ((week - startWeek) % rule.interval !== 0) continue;
      const candidate = candidateForDate(dayNumber);
      if (candidate.getTime() > afterMs) return candidate;
    }
  } else {
    const dayOfMonth = rule.dayOfMonth || 1;
    let year = local.year;
    let month = local.month;
    const maxMonths = 12 * Math.max(1, rule.interval) + 24;
    for (let step = 0; step <= maxMonths; step += 1) {
      const day = Math.min(dayOfMonth, daysInMonth(year, month));
      const candidate = zonedTimeToUtc(year, month, day, hour, minute, tz);
      if (candidate.getTime() > afterMs) return candidate;
      month += rule.interval;
      while (month > 12) {
        month -= 12;
        year += 1;
      }
    }
  }
  throw new ScheduleError("Could not compute the next recurrence time.", 400, "INVALID_RECURRENCE");
}

export function firstOccurrence(rule: RecurrenceRule, timezone: string, startAt: Date): Date {
  return nextOccurrence(rule, timezone, new Date(startAt.getTime() - 1));
}

export function previewNextRuns(
  rule: RecurrenceRule,
  timezone: string,
  startAt: Date,
  count = 5
): string[] {
  const out: string[] = [];
  let cursor = new Date(startAt.getTime() - 1);
  const safeCount = Math.max(1, Math.min(20, count));
  for (let index = 0; index < safeCount; index += 1) {
    const next = nextOccurrence(rule, timezone, cursor);
    out.push(next.toISOString());
    cursor = next;
  }
  return out;
}
