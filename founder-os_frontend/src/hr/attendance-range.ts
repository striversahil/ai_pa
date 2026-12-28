// Frontend range presets for Attendance → Summary (same pattern as the Sales
// leaderboard PeriodRangePicker). Default period is "This Month".
export type AttendancePeriod = "month" | "lastmonth" | "week" | "year";

export const ATTENDANCE_PERIODS: Array<{ key: AttendancePeriod; label: string }> = [
  { key: "month", label: "This Month" },
  { key: "lastmonth", label: "Last Month" },
  { key: "week", label: "This Week" },
  { key: "year", label: "This Year" },
];

function shiftDate(date: string, delta: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta, 12)).toISOString().slice(0, 10);
}

function monthRangeOf(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

export function attendancePresetRange(period: AttendancePeriod, today: string): { from: string; to: string } {
  if (period === "lastmonth") {
    const [y, m] = today.slice(0, 7).split("-").map(Number);
    const prev = new Date(Date.UTC(y, m - 2, 1, 12));
    const key = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`;
    return monthRangeOf(key);
  }
  if (period === "week") {
    const [y, m, d] = today.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
    const offset = (weekday + 6) % 7; // Monday start
    return { from: shiftDate(today, -offset), to: today };
  }
  if (period === "year") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}
