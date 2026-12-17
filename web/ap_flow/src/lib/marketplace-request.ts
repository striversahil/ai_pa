export function isValidIpEntry(entry: string): boolean {
  const clean = entry.trim();
  if (!clean) return false;
  const [ip, bits, extra] = clean.split("/");
  if (extra !== undefined) return false;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    if (v4.slice(1).some((part) => Number(part) > 255)) return false;
    if (bits !== undefined && !/^\d{1,2}$/.test(bits)) return false;
    return bits === undefined || Number(bits) <= 32;
  }
  if (/^[0-9a-fA-F:]+$/.test(ip) && ip.includes(":")) {
    if (bits !== undefined && !/^\d{1,3}$/.test(bits)) return false;
    return bits === undefined || Number(bits) <= 128;
  }
  return false;
}

export function parseAllowedIps(input: string | string[]): { entries: string[]; invalid: string[] } {
  const list = Array.isArray(input) ? input : input.split(/[\n,]+/);
  const entries: string[] = [];
  const invalid: string[] = [];
  for (const part of list) {
    const clean = part.trim();
    if (!clean) continue;
    if (!isValidIpEntry(clean)) invalid.push(clean);
    else if (!entries.includes(clean)) entries.push(clean);
  }
  return { entries, invalid };
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    value = (value << 8) + n;
  }
  return value >>> 0;
}

export function ipMatchesAllowed(ip: string, allowed: string[]): boolean {
  const clean = ip.trim().replace(/^::ffff:/i, "");
  if (allowed.length === 0) return true;
  for (const entry of allowed) {
    const [rawBase, bits] = entry.trim().split("/");
    const base = rawBase.replace(/^::ffff:/i, "");
    if (!bits && base === clean) return true;
    const target = ipv4ToInt(base);
    const candidate = ipv4ToInt(clean);
    if (target !== null && candidate !== null) {
      const mask = bits === undefined ? 32 : Number(bits);
      if (mask < 0 || mask > 32) continue;
      const shift = mask === 0 ? 0 : 32 - mask;
      const prefix = mask === 0 ? 0 : (0xffffffff << shift) >>> 0;
      if ((target & prefix) === (candidate & prefix)) return true;
      continue;
    }
    if (bits && clean.toLowerCase().startsWith(base.toLowerCase())) return true;
  }
  return false;
}

export function istDateParts(date: Date): { date: string; dateTime: string; isoDate: string } {
  const shifted = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const year = shifted.getUTCFullYear();
  const hours = String(shifted.getUTCHours()).padStart(2, "0");
  const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");
  const seconds = String(shifted.getUTCSeconds()).padStart(2, "0");
  return {
    date: `${day}-${month}-${year}`,
    dateTime: `${day}-${month}-${year}${hours}:${minutes}:${seconds}`,
    isoDate: `${year}-${month}-${day}`,
  };
}

export interface PullWindow {
  start: Date;
  end: Date;
  cursorAfter: Date;
}

export function buildPullUrl(
  provider: string,
  credentials: Record<string, string>,
  window: { start: Date; end: Date }
): string | null {
  if (provider === "indiamart") {
    const params = new URLSearchParams();
    params.set("glusr_crm_key", credentials.crmKey || "");
    params.set("start_time", istDateParts(window.start).dateTime);
    params.set("end_time", istDateParts(window.end).dateTime);
    return "https://mapi.indiamart.com/wservce/crm/crmListing/v2/?" + params.toString();
  }
  if (provider === "tradeindia") {
    const params = new URLSearchParams();
    params.set("userid", credentials.userId || "");
    params.set("profile_id", credentials.profileId || "");
    params.set("key", credentials.apiKey || "");
    params.set("from_date", istDateParts(window.start).date);
    params.set("to_date", istDateParts(window.end).date);
    return "https://www.tradeindia.com/utils/my_inquiry.html?" + params.toString();
  }
  return null;
}

/**
 * Cursor-based fetch window for pull connectors. Advances at most the provider's
 * per-call max (7 days for IndiaMART), keeps a rolling overlap to avoid boundary
 * misses and never looks back further than the provider's 365-day history.
 */
export function computePullWindow(input: {
  now: Date;
  cursor?: string | null;
  lastSyncedAt?: string | null;
  backfillDays?: number;
  maxWindowDays?: number;
  overlapMinutes?: number;
}): PullWindow | null {
  const nowMs = input.now.getTime();
  if (!Number.isFinite(nowMs)) return null;
  const day = 24 * 60 * 60 * 1000;
  const overlap = Math.max(0, input.overlapMinutes ?? 5) * 60 * 1000;
  const maxWindow = Math.max(1, input.maxWindowDays ?? 7) * day;
  const historyCap = 365 * day;
  const backfill = Math.max(0, Math.min(365, input.backfillDays ?? 1)) * day;
  const earliest = nowMs - historyCap;

  let cursorMs = NaN;
  if (input.cursor) cursorMs = Date.parse(input.cursor);
  let lastMs = NaN;
  if (input.lastSyncedAt) lastMs = Date.parse(input.lastSyncedAt);

  let startMs: number;
  if (Number.isFinite(cursorMs)) startMs = cursorMs;
  else if (Number.isFinite(lastMs)) startMs = Math.min(lastMs - overlap, nowMs);
  else startMs = nowMs - Math.max(backfill, overlap);

  startMs = Math.max(earliest, Math.min(startMs, nowMs));
  if (startMs >= nowMs - 1000) startMs = nowMs - Math.max(overlap, 1000);
  const endMs = Math.min(startMs + maxWindow, nowMs);
  if (endMs <= startMs) return null;
  const cursorAfter = Math.max(startMs + 1000, endMs - overlap);
  return {
    start: new Date(startMs),
    end: new Date(endMs),
    cursorAfter: new Date(Math.min(cursorAfter, nowMs)),
  };
}
