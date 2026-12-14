#!/usr/bin/env node

/**
 * db-backup-retention.js — the GFS retention ladder → R2 lifecycle policy.
 *
 * Pure and testable: no fs, network or wrangler. `scripts/db-backup-runner.js`
 * imports it to build the policy it applies nightly, and
 * `scripts/guards/db-backup.test.mjs` imports it to pin the calendar math.
 *
 * Semantics (age-based — R2 lifecycle can only express "delete after X"):
 *   daily   keep the last `dailyDays` days              (maxAge = N days)
 *   weekly  keep the last `weeklyWeeks` weeks           (maxAge = N × 7 days)
 *   monthly keep the last `monthlyMonths` calendar months (cutoff pinned to
 *           the 1st of the (N-1)th month back; month lengths are exact)
 *   yearly  keep the last `yearlyYears` calendar years  (cutoff pinned to Jan 1
 *           of the (N-1)th year back; leap years are exact)
 * A tier set to 0 is off: no new copies are written and the prefix drains in a
 * day (maxAge = 1). Daily/weekly are fixed-length; monthly/yearly are re-derived
 * every run from the IST calendar so they no longer use a 30/365 approximation.
 * The +1 day grace stops the boundary object from expiring a few hours early,
 * since R2 evaluates continuously between the nightly runs.
 */

'use strict';

const DAY_SECONDS = 86_400;

// Mirror of founder-os_backend/src/shared/app-settings.ts (validator source of
// truth). Re-clamped here so a bad /api/runner/backup-config body can never
// widen retention.
const DEFAULT_RETENTION = { dailyDays: 14, weeklyWeeks: 8, monthlyMonths: 12, yearlyYears: 5 };
const RETENTION_LIMITS = {
  dailyDays: [1, 365],
  weeklyWeeks: [0, 520],
  monthlyMonths: [0, 120],
  yearlyYears: [0, 100],
};

function clampRetention(cfg) {
  const out = { ...DEFAULT_RETENTION };
  if (cfg && typeof cfg === 'object') {
    for (const key of Object.keys(RETENTION_LIMITS)) {
      const n = Number(cfg[key]);
      const [min, max] = RETENTION_LIMITS[key];
      if (Number.isInteger(n) && n >= min && n <= max) out[key] = n;
    }
  }
  return out;
}

/** IST calendar date parts for `now` (never the runner's local TZ). */
function istDateParts(now = new Date()) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) };
}

const utcMidnight = (y, m, d) => Date.UTC(y, m - 1, d);

/** Shift a (year, month) by `delta` months; month is 1-based. */
function shiftMonth(y, m, delta) {
  const idx = y * 12 + (m - 1) + delta;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

const daysBetweenUTC = (a, b) => Math.round((b - a) / 86_400_000);

/**
 * Retention window for one tier, in whole days, as of `now` (IST).
 * Daily/weekly are exact multiples. Monthly/yearly pin the cutoff to the start
 * of the (N-1)th period back, so the rule advances exactly one calendar
 * month/year when the period rolls over, then stays stable (maxAge grows with
 * the day, so `now - maxAge` stays on the cutoff).
 */
function tierMaxAgeDays(tier, n, now = new Date()) {
  if (n <= 0) return 1; // tier off → drain within a day
  if (tier === 'daily') return n;
  if (tier === 'weekly') return n * 7;
  const p = istDateParts(now);
  const today = utcMidnight(p.year, p.month, p.day);
  const cutoff = tier === 'monthly'
    ? (() => { const s = shiftMonth(p.year, p.month, -(n - 1)); return utcMidnight(s.y, s.m, 1); })()
    : utcMidnight(p.year - (n - 1), 1, 1);
  return Math.max(1, daysBetweenUTC(cutoff, today) + 1);
}

/**
 * Full R2 lifecycle policy for the ladder. One age rule per tier prefix plus
 * the multipart-abort rule (R2 `lifecycle set` REPLACES the whole policy, so
 * this must always include it). `latest.*` has no prefix and is never expired.
 */
function lifecyclePolicy(retention, now = new Date()) {
  const r = clampRetention(retention);
  const expire = (id, prefix, days) => ({
    id,
    enabled: true,
    conditions: { prefix },
    deleteObjectsTransition: { condition: { type: 'Age', maxAge: Math.max(1, days) * DAY_SECONDS } },
  });
  return {
    rules: [
      expire('daily', 'daily/', tierMaxAgeDays('daily', r.dailyDays, now)),
      expire('weekly', 'weekly/', tierMaxAgeDays('weekly', r.weeklyWeeks, now)),
      expire('monthly', 'monthly/', tierMaxAgeDays('monthly', r.monthlyMonths, now)),
      expire('yearly', 'yearly/', tierMaxAgeDays('yearly', r.yearlyYears, now)),
      {
        id: 'abort-multipart',
        enabled: true,
        conditions: {},
        abortMultipartUploadsTransition: { condition: { type: 'Age', maxAge: 7 * DAY_SECONDS } },
      },
    ],
  };
}

module.exports = {
  DEFAULT_RETENTION,
  RETENTION_LIMITS,
  DAY_SECONDS,
  clampRetention,
  istDateParts,
  shiftMonth,
  tierMaxAgeDays,
  lifecyclePolicy,
};